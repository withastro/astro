import type { AstroComponentMetadata, NamedSSRLoadedRendererValue } from '@astrojs/runtime/types';
import { Component as BaseComponent, h, isValidElement, type VNode } from 'preact';
import { renderToStringAsync } from 'preact-render-to-string';
import { getContext, incrementIslandId } from './context.js';
import { withIslandMask } from './island-mask.js';
import { restoreSignalsOnProps, serializeSignals } from './signals.js';
import StaticHtml from './static-html.js';
import type { AstroPreactAttrs, RendererContext, RendererOptions } from './types.js';
import { createFilter } from '@astrojs/internal-helpers/create-filter';

const slotName = (str: string) => str.trim().replace(/[-_]([a-z])/g, (_, w) => w.toUpperCase());

let originalConsoleError: typeof console.error;
let consoleFilterRefs = 0;

const filters = new WeakMap<RendererOptions, ((id: string) => boolean) | null>();

function getFilter(opts: RendererOptions | undefined) {
	if (!opts) return null;
	let filter = filters.get(opts);
	if (filter === undefined) {
		filter = opts.include || opts.exclude ? createFilter(opts.include, opts.exclude) : null;
		filters.set(opts, filter);
	}
	return filter;
}

/**
 * Whether a component's return value is something Preact renders: nothing, a Preact vnode, or an
 * array of those. Used to trust an empty render, since Preact also renders a React element (which
 * isn't a valid Preact element, even with `preact/compat`) to an empty string.
 */
function isPreactOutput(value: unknown): boolean {
	if (value == null || typeof value === 'boolean') return true;
	if (Array.isArray(value)) return value.every(isPreactOutput);
	return isValidElement(value);
}

async function check(
	this: RendererContext,
	Component: any,
	props: Record<string, any>,
	children: any,
	metadata?: AstroComponentMetadata,
) {
	if (typeof Component !== 'function') return false;
	if (Component.name === 'QwikComponent') return false;

	const componentUrl = metadata?.componentUrl;
	const filter = getFilter(this?.options);
	if (filter && componentUrl && !filter(componentUrl)) {
		return false;
	}

	if (Component.prototype != null && typeof Component.prototype.render === 'function') {
		return BaseComponent.isPrototypeOf(Component);
	}

	// When the user's include/exclude filter matched, it can break the tie for components
	// that legitimately render nothing. The trial render still decides everything else.
	// See https://github.com/withastro/astro/issues/19077
	const filterMatched = filter != null && componentUrl != null;
	let returned: unknown;
	let Tested = Component;
	if (filterMatched) {
		// Record what the component returns, so an empty render of Preact output can be told
		// apart from one caused by output Preact can't render (e.g. a React element).
		Tested = function (this: unknown, ...args: unknown[]) {
			returned = Component.apply(this, args);
			return returned;
		};
		Tested.defaultProps = Component.defaultProps;
		Tested.contextType = Component.contextType;
	}

	useConsoleFilter();

	try {
		const { html } = await renderToStaticMarkup.call(this, Tested, props, children, undefined);
		if (typeof html !== 'string') {
			return false;
		}

		// There are edge cases (SolidJS) where Preact *might* render a string,
		// but components would be <undefined></undefined>
		// It also might render an empty string, which is only trusted when the filter matched
		// and the component returned Preact output (e.g. `null`, or a fragment that renders nothing).
		if (html === '') return filterMatched && isPreactOutput(returned);
		return !html.includes('<undefined>');
	} catch (e) {
		// Surface the component's own error if no other renderer claims it.
		if (filterMatched) throw e;
		return false;
	} finally {
		finishUsingConsoleFilter();
	}
}

function shouldHydrate(metadata: AstroComponentMetadata | undefined) {
	// Adjust how this is hydrated only when the version of Astro supports `astroStaticSlot`
	return metadata?.astroStaticSlot ? !!metadata.hydrate : true;
}

async function renderToStaticMarkup(
	this: RendererContext,
	Component: any,
	props: Record<string, any>,
	{ default: children, ...slotted }: Record<string, any>,
	metadata: AstroComponentMetadata | undefined,
) {
	const ctx = getContext(this.result);

	const slots: Record<string, ReturnType<typeof h>> = {};
	for (const [key, value] of Object.entries(slotted)) {
		const name = slotName(key);
		slots[name] = h(StaticHtml, {
			hydrate: shouldHydrate(metadata),
			value,
			name,
		}) as VNode<any>;
	}

	// Restore signals back onto props so that they will be passed as-is to components
	let propsMap = restoreSignalsOnProps(ctx, props);

	const newProps = { ...props, ...slots };

	const attrs: AstroPreactAttrs = {};
	serializeSignals(ctx, props, attrs, propsMap);
	const islandId = incrementIslandId(ctx);
	attrs['data-preact-island-id'] = islandId.toString();

	const vNode: VNode<any> = h(
		Component,
		newProps,
		children != null
			? h(StaticHtml, {
					hydrate: shouldHydrate(metadata),
					value: children,
				})
			: children,
	);
	const html = await renderToStringAsync(withIslandMask(vNode, islandId));
	return { attrs, html };
}

/**
 * Reduces console noise by filtering known non-problematic errors.
 *
 * Performs reference counting to allow parallel usage from async code.
 *
 * To stop filtering, please ensure that there always is a matching call
 * to `finishUsingConsoleFilter` afterwards.
 */
function useConsoleFilter() {
	consoleFilterRefs++;

	if (!originalConsoleError) {
		originalConsoleError = console.error;

		try {
			console.error = filteredConsoleError;
		} catch {
			// If we're unable to hook `console.error`, just accept it
		}
	}
}

/**
 * Indicates that the filter installed by `useConsoleFilter`
 * is no longer needed by the calling code.
 */
function finishUsingConsoleFilter() {
	consoleFilterRefs--;

	// Note: Instead of reverting `console.error` back to the original
	// when the reference counter reaches 0, we leave our hook installed
	// to prevent potential race conditions once `check` is made async
}

/**
 * Hook/wrapper function for the global `console.error` function.
 *
 * Ignores known non-problematic errors while any code is using the console filter.
 * Otherwise, simply forwards all arguments to the original function.
 */
function filteredConsoleError(msg: string, ...rest: any[]) {
	if (
		consoleFilterRefs > 0 &&
		!process.env.ASTRO_INTERNAL_TEST_DISABLE_CONSOLE_FILTER &&
		typeof msg === 'string'
	) {
		// In `check`, we attempt to render JSX components through Preact.
		// When attempting this on a React component, React may output
		// the following error, which we can safely filter out:
		const isKnownReactHookError =
			msg.includes('Invalid hook call.') &&
			// for React v18 and earlier
			(msg.includes('https://reactjs.org/link/invalid-hook-call') ||
				// for React v19 and later
				msg.includes('https://react.dev/link/invalid-hook-call'));
		if (isKnownReactHookError) return;
	}
	originalConsoleError(msg, ...rest);
}

const renderer: NamedSSRLoadedRendererValue = {
	name: '@astrojs/preact',
	check,
	renderToStaticMarkup,
	supportsAstroStaticSlot: true,
};

export default renderer;
