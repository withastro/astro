import type { AstroComponentMetadata, NamedSSRLoadedRendererValue } from '@astrojs/runtime/types';
import React from 'react';
import ReactDOM from 'react-dom/server';
import { childrenPropToHtml } from './children-prop.js';
import { incrementComponentIndex, incrementId } from './context.js';
import StaticHtml from './static-html.js';
import type { RendererContext, RendererOptions } from './types.js';
import { createFilter } from '@astrojs/internal-helpers/create-filter';

const slotName = (str: string) => str.trim().replace(/[-_]([a-z])/g, (_, w) => w.toUpperCase());
const reactTypeof = Symbol.for('react.element');
const reactTransitionalTypeof = Symbol.for('react.transitional.element');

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

function isReactElement(value: any): boolean {
	return value?.['$$typeof'] === reactTypeof || value?.['$$typeof'] === reactTransitionalTypeof;
}

/**
 * Whether a component's return value is nothing, a React element, or an array of those. Used to
 * claim a component whose include/exclude filter matched even when it doesn't return a single
 * React element (e.g. `null`).
 */
function isReactOutput(value: unknown): boolean {
	if (value == null || typeof value === 'boolean') return true;
	if (Array.isArray(value)) return value.every(isReactOutput);
	return isReactElement(value);
}

async function check(
	this: RendererContext,
	Component: any,
	props: Record<string, any>,
	children: any,
	metadata?: AstroComponentMetadata,
) {
	// Note: there are packages that do some unholy things to create "components".
	// Checking the $$typeof property catches most of these patterns.
	if (typeof Component === 'object') {
		return Component['$$typeof']?.toString().slice('Symbol('.length).startsWith('react') ?? false;
	}
	if (typeof Component !== 'function') return false;
	if (Component.name === 'QwikComponent') return false;

	// Preact forwarded-ref components can be functions, which React does not support
	if (typeof Component === 'function' && Component['$$typeof'] === Symbol.for('react.forward_ref'))
		return false;

	if (Component.prototype != null && typeof Component.prototype.render === 'function') {
		return React.Component.isPrototypeOf(Component) || React.PureComponent.isPrototypeOf(Component);
	}

	const filter = getFilter(this?.options);
	if (filter && metadata?.componentUrl && !filter(metadata.componentUrl)) {
		return false;
	}

	// When the user's include/exclude filter matched, it can break the tie for components
	// that legitimately render nothing. The trial render still decides everything else.
	// See https://github.com/withastro/astro/issues/19077
	const filterMatched = filter != null && metadata?.componentUrl != null;

	let isReactComponent = false;
	let error: unknown;
	function Tester(...args: Array<any>) {
		try {
			const vnode = Component(...args);
			if (isReactElement(vnode) || (filterMatched && isReactOutput(vnode))) {
				isReactComponent = true;
			}
		} catch (e) {
			error = e;
		}

		return React.createElement('div');
	}

	await renderToStaticMarkup.call(this, Tester, props, children);

	// Surface the component's own error if no other renderer claims it.
	if (!isReactComponent && filterMatched && error) throw error;

	return isReactComponent;
}

async function getNodeWritable(): Promise<typeof import('node:stream').Writable> {
	let nodeStreamBuiltinModuleName = 'node:stream';
	let { Writable } = await import(/* @vite-ignore */ nodeStreamBuiltinModuleName);
	return Writable;
}

function needsHydration(metadata?: AstroComponentMetadata) {
	// Adjust how this is hydrated only when the version of Astro supports `astroStaticSlot`
	return metadata?.astroStaticSlot ? !!metadata.hydrate : true;
}

async function renderToStaticMarkup(
	this: RendererContext,
	Component: any,
	props: Record<string, any>,
	{ default: children, ...slotted }: Record<string, any>,
	metadata?: AstroComponentMetadata,
) {
	let prefix;
	let componentIndex = 0;
	if (this && this.result) {
		prefix = incrementId(this.result);
		componentIndex = incrementComponentIndex(this.result, Component);
	}
	const attrs: Record<string, any> = { prefix };
	const opts = this?.options ?? {};

	delete props['class'];
	const slots: Record<string, any> = {};
	for (const [key, value] of Object.entries(slotted)) {
		const name = slotName(key);
		slots[name] = React.createElement(StaticHtml, {
			hydrate: needsHydration(metadata),
			value,
			name,
		});
	}
	// Note: create newProps to avoid mutating `props` before they are serialized
	const newProps = {
		...props,
		...slots,
	};
	// Without hydration, a string `children` prop stays in `newProps` for React to render as text.
	// Astro only removes the wrappers around the slot HTML it passes in, so a wrapper added here
	// would be left in the output.
	const childrenPropAsText =
		children == null && typeof props.children === 'string' && !needsHydration(metadata);
	const newChildren =
		children ?? (childrenPropAsText ? undefined : childrenPropToHtml(props.children));
	if (children && opts.experimentalReactChildren) {
		attrs['data-react-children'] = true;
		const convert = await import('./vnode-children.js').then((mod) => mod.default);
		newProps.children = convert(children);
	} else if (newChildren != null) {
		newProps.children = React.createElement(StaticHtml, {
			hydrate: needsHydration(metadata),
			value: newChildren,
		});
	}
	const formState = this ? await getFormState(this) : undefined;
	if (formState) {
		attrs['data-action-result'] = JSON.stringify(formState[0]);
		attrs['data-action-key'] = formState[1];
		attrs['data-action-name'] = formState[2];
	}
	// React keys each `useActionState()` by the component's name, key and position in its root,
	// and applies `formState` wherever the key matches. Every island is its own root, so islands
	// of one component would share a key, and a form submitted from one would set the state of
	// all. The prefix keeps these keys apart from short keys such as `'1'` that a user passes.
	// See https://github.com/withastro/astro/issues/18874
	if (componentIndex > 0 && newProps.key === undefined) {
		newProps.key = `astro-island-${componentIndex}`;
	}
	const vnode = React.createElement(Component, newProps);
	const renderOptions = {
		identifierPrefix: prefix,
		formState,
		// The HTML is buffered before Astro writes it, so React 19 must not outline large
		// boundaries into hidden segments revealed by inline scripts, which `security.csp`
		// blocks and which never run without JavaScript.
		// See https://github.com/withastro/astro/issues/18788
		progressiveChunkSize: Number.POSITIVE_INFINITY,
	};
	let html: string;
	if (opts.experimentalDisableStreaming) {
		html = ReactDOM.renderToString(vnode, renderOptions);
	} else if ('renderToReadableStream' in ReactDOM) {
		html = await renderToReadableStreamAsync(vnode, renderOptions);
	} else {
		html = await renderToPipeableStreamAsync(vnode, renderOptions);
	}
	// Preserve React's resource links. Automatic hints and component-authored links
	// can have identical markup, so filtering the HTML would also remove explicit
	// stylesheets and preloads (and can break hydration with React 18).
	// React handles its hoisted resources during hydration.
	// See: https://github.com/withastro/astro/issues/18418
	return { html, attrs };
}

async function getFormState({
	result,
}: RendererContext): Promise<
	[actionResult: any, actionKey: string, actionName: string] | undefined
> {
	const { request, actionResult } = result;

	if (!actionResult || !request) return undefined;
	if (!isFormRequest(request.headers.get('content-type'))) return undefined;

	const { searchParams } = new URL(request.url);
	const formData = await request.clone().formData();
	/**
	 * The key generated by React to identify each `useActionState()` call.
	 * @example "k511f74df5a35d32e7cf266450d85cb6c"
	 */
	const actionKey = formData.get('$ACTION_KEY')?.toString();
	/**
	 * The action name returned by an action's `toString()` property.
	 * This matches the endpoint path.
	 * @example "/_actions/blog.like"
	 */
	const actionName = searchParams.get('_action');

	if (!actionKey || !actionName) return undefined;

	return [actionResult, actionKey, actionName];
}

async function renderToPipeableStreamAsync(vnode: any, options: Record<string, any>) {
	const Writable = await getNodeWritable();
	let html = '';
	return new Promise<string>((resolve, reject) => {
		let error = undefined;
		let stream = ReactDOM.renderToPipeableStream(vnode, {
			...options,
			onError(err) {
				error = err;
				reject(error);
			},
			onAllReady() {
				stream.pipe(
					new Writable({
						write(chunk, _encoding, callback) {
							html += chunk.toString('utf-8');
							callback();
						},
						destroy() {
							resolve(html);
						},
					}),
				);
			},
		});
	});
}

/**
 * Use a while loop instead of "for await" due to cloudflare and Vercel Edge issues
 * See https://github.com/facebook/react/issues/24169
 */
async function readResult(stream: ReactDOM.ReactDOMServerReadableStream) {
	const reader = stream.getReader();
	let result = '';
	const decoder = new TextDecoder('utf-8');
	while (true) {
		const { done, value } = await reader.read();
		if (done) {
			if (value) {
				result += decoder.decode(value);
			} else {
				// This closes the decoder
				decoder.decode(new Uint8Array());
			}

			return result;
		}
		result += decoder.decode(value, { stream: true });
	}
}

async function renderToReadableStreamAsync(vnode: any, options: Record<string, any>) {
	const stream = await ReactDOM.renderToReadableStream(vnode, options);
	// Waiting for suspended boundaries keeps their content in place instead of behind
	// fallbacks swapped by inline scripts, matching the `onAllReady` wait in
	// `renderToPipeableStreamAsync`.
	await stream.allReady;
	return await readResult(stream);
}

const formContentTypes = ['application/x-www-form-urlencoded', 'multipart/form-data'];

function isFormRequest(contentType: string | null) {
	// Split off parameters like charset or boundary
	// https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Type#content-type_in_html_forms
	const type = contentType?.split(';')[0].toLowerCase();

	return formContentTypes.some((t) => type === t);
}

const renderer: NamedSSRLoadedRendererValue = {
	name: '@astrojs/react',
	check,
	renderToStaticMarkup,
	supportsAstroStaticSlot: true,
};

export default renderer;
