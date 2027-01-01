import { clsx } from 'clsx';
import { AstroError, AstroErrorData } from '../../core/errors/index.js';
import type {
	AstroComponentMetadata,
	RenderRouteInfo,
	SSRLoadedRenderer,
	SSRResult,
} from '../../../types.js';
import { escapeHTML, markHTMLString } from '../escape.js';
import { extractDirectives, generateHydrateScript } from '../hydration.js';
import { serializeProps } from '../serialize.js';
import { shorthash } from '../shorthash.js';
import { isPromise } from '../util.js';
import { type AstroComponentFactory, isAstroComponentFactory } from './astro/factory.js';
import { renderTemplate } from './astro/index.js';
import { createAstroComponentInstance } from './astro/instance.js';
import {
	chunkToString,
	Fragment,
	type RenderDestination,
	Renderer,
	type RenderInstance,
} from './common.js';
import { componentIsHTMLElement, renderHTMLElement } from './dom.js';
import { maybeRenderHead } from './head.js';
import { createRenderInstruction } from './instruction.js';
import { bufferPropagatedHead } from './head-propagation/runtime.js';
import { containsServerDirective, ServerIslandComponent } from './server-islands.js';
import { renderChild } from './any.js';
import { type ComponentSlots, renderSlots, renderSlotToString } from './slot.js';
import {
	formatList,
	internalSpreadAttributes,
	renderElement,
	sanitizeElementName,
	voidElementNames,
} from './util.js';

const needsHeadRenderingSymbol = Symbol.for('astro.needsHeadRendering');
const rendererAliases = new Map([['solid', 'solid-js']]);
const clientOnlyValues = new Set(['solid-js', 'react', 'preact', 'vue', 'svelte']);

function guessRenderers(componentUrl?: string): string[] {
	const extname = componentUrl?.split('.').pop();
	switch (extname) {
		case 'svelte':
			return ['@astrojs/svelte'];
		case 'vue':
			return ['@astrojs/vue'];
		case 'jsx':
		case 'tsx':
			return ['@astrojs/react', '@astrojs/preact', '@astrojs/solid-js', '@astrojs/vue (jsx)'];
		case undefined:
		default:
			return [
				'@astrojs/react',
				'@astrojs/preact',
				'@astrojs/solid-js',
				'@astrojs/vue',
				'@astrojs/svelte',
			];
	}
}

function isFragmentComponent(Component: unknown) {
	return Component === Fragment;
}

function isHTMLComponent(Component: unknown) {
	return Component && (Component as any)['astro:html'] === true;
}

// Attributes a renderer can put on a slot wrapper: `name="..."`, or a bare name such as Vue's
// `data-v-*-s` slot scope id. Quotes are only matched in `="..."` pairs, so text that looks like
// a wrapper inside an attribute value of the slotted HTML can never be removed together with
// just one of the surrounding quotes, which would let the rest of the value be parsed as markup.
const SLOT_WRAPPER_ATTRS = String.raw`(?:\s+[^\s"'<>/=]+(?:="[^"<>]*")?)*\s*`;

/**
 * Slot HTML prepared for a framework component render whose slot wrappers are removed
 * from the renderer output afterwards.
 */
export interface StaticSlots {
	/** Random value that neither the slot HTML nor the component's own output can contain. */
	token: string;
	/** The HTML of each slot, indexed by the number in its marker. */
	values: string[];
	/** The slots to pass to the renderer, each starting with a marker comment. */
	children: Record<string, any>;
}

function slotMarker(token: string, index: number | string) {
	return `<!--astro-slot:${token}:${index}-->`;
}

/**
 * Starts the HTML of each slot with a comment that carries a random token and the slot's index.
 * Renderers place slot HTML directly inside their wrapper element, so the marker sits right
 * after the wrapper's opening tag, and the slot HTML is followed by its closing tag. This lets
 * {@link removeStaticAstroSlot} find exactly the wrappers the renderer added.
 */
export function markStaticSlots(slots: Record<string, any>): StaticSlots {
	const token = crypto.randomUUID().replaceAll('-', '');
	const values: string[] = [];
	const children: Record<string, any> = {};
	for (const [key, value] of Object.entries(slots)) {
		if (value == null) {
			children[key] = value;
			continue;
		}
		const html = String(value);
		children[key] = markHTMLString(slotMarker(token, values.length) + html);
		values.push(html);
	}
	return { token, values, children };
}

/**
 * Removes the `<astro-static-slot>` wrappers (or `<astro-slot>` for renderers without
 * static slot support) that a framework renderer put around slot HTML prepared by
 * {@link markStaticSlots}, together with the marker comments.
 *
 * A wrapper is only removed when its opening tag is directly followed by a marker with the
 * same token and the marked slot HTML is directly followed by the closing tag. Wrapper-like
 * text anywhere else in `html`, for example in `<script>` content or in attribute values,
 * is left as it is.
 */
export function removeStaticAstroSlot(
	html: string,
	{ token, values }: Pick<StaticSlots, 'token' | 'values'>,
	supportsAstroStaticSlot = true,
): string {
	const tag = supportsAstroStaticSlot ? 'astro-static-slot' : 'astro-slot';
	const closingTag = `</${tag}>`;
	const wrapperExp = new RegExp(
		`<${tag}${SLOT_WRAPPER_ATTRS}>${slotMarker(token, String.raw`(\d+)`)}`,
		'g',
	);
	let output = '';
	let last = 0;
	let match: RegExpExecArray | null;
	while ((match = wrapperExp.exec(html))) {
		const contentStart = match.index + match[0].length;
		const value = values[Number(match[1])];
		if (
			value !== undefined &&
			html.startsWith(value, contentStart) &&
			html.startsWith(closingTag, contentStart + value.length)
		) {
			output += html.slice(last, match.index) + value;
			last = contentStart + value.length + closingTag.length;
			wrapperExp.lastIndex = last;
		}
	}
	output += html.slice(last);
	// Markers left behind by renderers that insert slot HTML without a wrapper, or change it.
	return output.replace(new RegExp(slotMarker(token, String.raw`\d+`), 'g'), '');
}

async function renderFrameworkComponent(
	result: SSRResult,
	displayName: string,
	Component: unknown,
	_props: Record<string | number, any>,
	slots: any = {},
): Promise<RenderInstance> {
	if (!Component && 'client:only' in _props === false) {
		throw new Error(
			`Unable to render ${displayName} because it is ${Component}!\nDid you forget to import the component or is it possible there is a typo?`,
		);
	}

	const { renderers, clientDirectives } = result;
	const metadata: AstroComponentMetadata = {
		astroStaticSlot: true,
		displayName,
	};

	const { hydration, isPage, props, propsWithoutTransitionAttributes } = extractDirectives(
		_props,
		clientDirectives,
	);
	let html = '';
	let attrs: Record<string, string> | undefined = undefined;

	if (hydration) {
		metadata.hydrate = hydration.directive as AstroComponentMetadata['hydrate'];
		metadata.hydrateArgs = hydration.value;
		metadata.componentExport = hydration.componentExport;
		metadata.componentUrl = hydration.componentUrl;
	}

	// Only read by the `client:only` fallback and the error paths below.
	const getValidRenderers = () => renderers.filter((r) => r.name !== 'astro:jsx');
	const { children, slotInstructions } = await renderSlots(result, slots);
	// The slot wrappers of a renderer's output are removed when the component is not hydrated,
	// except for pages and the `astro:jsx` renderer, whose output is written as it is.
	let staticSlots: StaticSlots | undefined;
	const staticSlotChildren = (r: SSRLoadedRenderer) => {
		if (hydration || isPage || r.name === 'astro:jsx') return children;
		staticSlots = markStaticSlots(children);
		return staticSlots.children;
	};

	// Call the renderers `check` hook to see if any claim this component.
	let renderer: SSRLoadedRenderer | undefined;
	if (metadata.hydrate !== 'only') {
		// If this component ran through `__astro_tag_component__`, we already know
		// which renderer to match to and can skip the usual `check` calls.
		// This will help us throw most relevant error message for modules with runtime errors
		let isTagged = false;
		try {
			isTagged = Component && (Component as any)[Renderer];
		} catch {
			// Accessing `Component[Renderer]` may throw if `Component` is a Proxy that doesn't
			// return the actual read-only value. In this case, ignore.
		}
		if (isTagged) {
			const rendererName = (Component as any)[Renderer];
			renderer = renderers.find(({ name }) => name === rendererName);
		}

		if (!renderer) {
			let error;
			for (const r of renderers) {
				try {
					if (
						await r.ssr.check.call(
							{ result, options: r.options },
							Component,
							props,
							children,
							metadata,
						)
					) {
						renderer = r;
						break;
					}
				} catch (e) {
					error ??= e;
				}
			}

			// If no renderer is found and there is an error, throw that error because
			// it is likely a problem with the component code.
			if (!renderer && error) {
				throw error;
			}
		}

		if (!renderer && typeof HTMLElement === 'function' && componentIsHTMLElement(Component)) {
			const output = await renderHTMLElement(
				result,
				Component as typeof HTMLElement,
				_props,
				slots,
			);
			return {
				render(destination) {
					destination.write(output);
				},
			};
		}
	} else {
		// Attempt: use explicitly passed renderer name for official renderers
		if (metadata.hydrateArgs) {
			const rendererName = rendererAliases.has(metadata.hydrateArgs)
				? rendererAliases.get(metadata.hydrateArgs)
				: metadata.hydrateArgs;
			if (clientOnlyValues.has(rendererName)) {
				renderer = renderers.find(
					({ name }) => name === `@astrojs/${rendererName}` || name === rendererName,
				);
			}
		}
		// Attempt: user only has a single renderer, default to that
		if (!renderer) {
			const validRenderers = getValidRenderers();
			if (validRenderers.length === 1) {
				renderer = validRenderers[0];
			}
		}
		// Attempt: can we guess the official renderer from the export extension?
		if (!renderer) {
			const extname = metadata.componentUrl?.split('.').pop();
			renderer = renderers.find(({ name }) => name === `@astrojs/${extname}` || name === extname);
		}
		// Attempt: use explicitly passed renderer name for custom renderers. This is put
		// last to avoid potential conflicts with the previous implementations.
		if (!renderer && metadata.hydrateArgs) {
			const rendererName = metadata.hydrateArgs;
			if (typeof rendererName === 'string') {
				renderer = renderers.find(({ name }) => name === rendererName);
			}
		}
	}

	let componentServerRenderEndTime;
	// If no one claimed the renderer
	if (!renderer) {
		const probableRendererNames = guessRenderers(metadata.componentUrl);
		const validRenderers = getValidRenderers();
		if (metadata.hydrate === 'only') {
			const rendererName = rendererAliases.has(metadata.hydrateArgs)
				? rendererAliases.get(metadata.hydrateArgs)
				: metadata.hydrateArgs;
			if (clientOnlyValues.has(rendererName)) {
				// throw an error if provide correct client:only directive but not find the renderer
				const plural = validRenderers.length > 1;
				throw new AstroError({
					...AstroErrorData.NoMatchingRenderer,
					message: AstroErrorData.NoMatchingRenderer.message(
						metadata.displayName,
						metadata?.componentUrl?.split('.').pop(),
						plural,
						validRenderers.length,
					),
					hint: AstroErrorData.NoMatchingRenderer.hint(
						formatList(probableRendererNames.map((r) => '`' + r + '`')),
					),
				});
			} else {
				// throw an error if an invalid hydration directive was provided
				throw new AstroError({
					...AstroErrorData.NoClientOnlyHint,
					message: AstroErrorData.NoClientOnlyHint.message(metadata.displayName),
					hint: AstroErrorData.NoClientOnlyHint.hint(
						probableRendererNames.map((r) => r.replace('@astrojs/', '')).join('|'),
					),
				});
			}
		} else if (typeof Component !== 'string') {
			const matchingRenderers = validRenderers.filter((r) =>
				probableRendererNames.includes(r.name),
			);
			const plural = validRenderers.length > 1;
			if (matchingRenderers.length === 0) {
				throw new AstroError({
					...AstroErrorData.NoMatchingRenderer,
					message: AstroErrorData.NoMatchingRenderer.message(
						metadata.displayName,
						metadata?.componentUrl?.split('.').pop(),
						plural,
						validRenderers.length,
					),
					hint: AstroErrorData.NoMatchingRenderer.hint(
						formatList(probableRendererNames.map((r) => '`' + r + '`')),
					),
				});
			} else if (matchingRenderers.length === 1) {
				// We already know that renderer.ssr.check() has failed
				// but this will throw a much more descriptive error!
				renderer = matchingRenderers[0];
				({ html, attrs } = await renderer.ssr.renderToStaticMarkup.call(
					{ result, options: renderer.options },
					Component,
					propsWithoutTransitionAttributes,
					staticSlotChildren(renderer),
					metadata,
				));
			} else {
				throw new Error(`Unable to render ${metadata.displayName}!

This component likely uses ${formatList(probableRendererNames)},
but Astro encountered an error during server-side rendering.

Please ensure that ${metadata.displayName}:
1. Does not unconditionally access browser-specific globals like \`window\` or \`document\`.
   If this is unavoidable, use the \`client:only\` hydration directive.
2. Does not conditionally return \`null\` or \`undefined\` when rendered on the server.
3. If using multiple JSX frameworks at the same time (e.g. React + Preact), pass the correct \`include\`/\`exclude\` options to integrations.

If you're still stuck, please open an issue on GitHub or join us at https://astro.build/chat.`);
			}
		}
	} else {
		if (metadata.hydrate === 'only') {
			html = await renderSlotToString(result, slots?.fallback);
		} else {
			const componentRenderStartTime =
				process.env.NODE_ENV === 'development' ? performance.now() : 0;
			({ html, attrs } = await renderer.ssr.renderToStaticMarkup.call(
				{ result, options: renderer.options },
				Component,
				propsWithoutTransitionAttributes,
				staticSlotChildren(renderer),
				metadata,
			));
			if (process.env.NODE_ENV === 'development')
				componentServerRenderEndTime = performance.now() - componentRenderStartTime;
		}
	}

	// This is a custom element without a renderer. Because of that, render it
	// as a string and the user is responsible for adding a script tag for the component definition.
	if (!html && typeof Component === 'string') {
		const Tag = sanitizeElementName(Component);
		const childSlots = Object.values(children).join('');

		const renderTemplateResult = renderTemplate`<${Tag}${internalSpreadAttributes(
			props,
			true,
			Tag,
		)}${markHTMLString(
			childSlots === '' && voidElementNames.test(Tag) ? `/>` : `>${childSlots}</${Tag}>`,
		)}`;

		html = '';
		const destination: RenderDestination = {
			write(chunk) {
				if (chunk instanceof Response) return;
				html += chunkToString(result, chunk);
			},
		};
		await renderTemplateResult.render(destination);
	}

	if (!hydration) {
		return {
			render(destination) {
				// If no hydration is needed, start rendering the html and return
				if (slotInstructions) {
					for (const instruction of slotInstructions) {
						destination.write(instruction);
					}
				}
				if (isPage || renderer?.name === 'astro:jsx') {
					destination.write(html);
				} else if (html && html.length > 0) {
					// Only renderer output can carry `<astro-static-slot>`; Astro's own markup never does.
					const output =
						renderer && staticSlots
							? removeStaticAstroSlot(html, staticSlots, renderer.ssr?.supportsAstroStaticSlot)
							: html;
					destination.write(markHTMLString(output));
				}
			},
		};
	}

	// Include componentExport name, componentUrl, and props in hash to dedupe identical islands
	const astroId = shorthash(
		`<!--${metadata.componentExport!.value}:${metadata.componentUrl}-->\n${html}\n${serializeProps(
			props,
			metadata,
		)}`,
	);

	const island = await generateHydrateScript(
		{ renderer: renderer!, result, astroId, props, attrs },
		metadata as Required<AstroComponentMetadata>,
	);

	if (componentServerRenderEndTime && process.env.NODE_ENV === 'development')
		island.props['server-render-time'] = componentServerRenderEndTime;

	// Render template if not all astro fragments are provided.
	let unrenderedSlots: string[] = [];
	if (html) {
		if (Object.keys(children).length > 0) {
			for (const key of Object.keys(children)) {
				let tagName = renderer?.ssr?.supportsAstroStaticSlot
					? !!metadata.hydrate
						? 'astro-slot'
						: 'astro-static-slot'
					: 'astro-slot';
				let expectedHTML =
					key === 'default' ? `<${tagName}>` : `<${tagName} name="${escapeHTML(key)}">`;
				if (!html.includes(expectedHTML)) {
					unrenderedSlots.push(key);
				}
			}
		}
	} else {
		unrenderedSlots = Object.keys(children);
	}
	const template =
		unrenderedSlots.length > 0
			? unrenderedSlots
					.map(
						(key) =>
							`<template data-astro-template${key !== 'default' ? `="${escapeHTML(key)}"` : ''}>${
								children[key]
							}</template>`,
					)
					.join('')
			: '';

	island.children = `${html ?? ''}${template}`;

	if (island.children) {
		island.props['await-children'] = '';
		// Marker to signal that Astro island children is completed while streaming
		island.children += `<!--astro:end-->`;
	}

	return {
		render(destination) {
			// Render the html
			if (slotInstructions) {
				for (const instruction of slotInstructions) {
					destination.write(instruction);
				}
			}
			destination.write(createRenderInstruction({ type: 'directive', hydration }));
			if (hydration.directive !== 'only' && renderer?.ssr.renderHydrationScript) {
				destination.write(
					createRenderInstruction({
						type: 'renderer-hydration-script',
						rendererName: renderer.name,
						render: renderer.ssr.renderHydrationScript,
					}),
				);
			}
			const renderedElement = renderElement('astro-island', island, false);
			destination.write(markHTMLString(renderedElement));
		},
	};
}

function renderFragmentComponent(result: SSRResult, slots: ComponentSlots = {}): RenderInstance {
	const slot = slots?.default;
	// Eagerly evaluate the slot to trigger creation of nested component instances
	// (and their propagator registration for head content like styles/scripts).
	// Without this, propagating components (e.g. Content from render()) nested inside
	// a Fragment named slot won't register before bufferHeadContent() runs.
	const preRendered = slot?.(result);
	return {
		render(destination) {
			if (preRendered == null) return;
			return renderChild(destination, preRendered);
		},
	};
}

async function renderHTMLComponent(
	result: SSRResult,
	Component: unknown,
	_props: Record<string | number, any>,
	slots: any = {},
): Promise<RenderInstance> {
	const { slotInstructions, children } = await renderSlots(result, slots);
	const html = (Component as any)({ slots: children });
	const hydrationHtml = slotInstructions
		? slotInstructions.map((instr) => chunkToString(result, instr)).join('')
		: '';
	return {
		render(destination) {
			destination.write(markHTMLString(hydrationHtml + html));
		},
	};
}

function renderAstroComponent(
	result: SSRResult,
	displayName: string,
	Component: AstroComponentFactory,
	props: Record<string | number, any>,
	slots: any = {},
): RenderInstance {
	if (containsServerDirective(props)) {
		const serverIslandComponent = new ServerIslandComponent(result, props, slots, displayName);
		result._metadata.propagators.add(serverIslandComponent);
		return serverIslandComponent;
	}

	return createAstroComponentInstance(result, displayName, Component, props, slots);
}

export function renderComponent(
	result: SSRResult,
	displayName: string,
	Component: unknown,
	props: Record<string | number, any>,
	slots: ComponentSlots = {},
): RenderInstance | Promise<RenderInstance> {
	if (isAstroComponentFactory(Component)) {
		return renderAstroComponent(result, displayName, Component, normalizeProps(props), slots);
	}

	if (isPromise(Component)) {
		return Component.catch(handleCancellation).then((x) => {
			return renderComponent(result, displayName, x, props, slots);
		});
	}

	if (isFragmentComponent(Component)) {
		return renderFragmentComponent(result, slots);
	}

	// Ensure directives (`class:list`) are processed
	props = normalizeProps(props);

	// .html components
	if (isHTMLComponent(Component)) {
		return renderHTMLComponent(result, Component, props, slots).catch(handleCancellation);
	}

	return renderFrameworkComponent(result, displayName, Component, props, slots).catch(
		handleCancellation,
	);

	function handleCancellation(e: unknown) {
		if (result.cancelled)
			return {
				render() {},
			};
		throw e;
	}
}

function normalizeProps(props: Record<string, any>): Record<string, any> {
	if (props['class:list'] !== undefined) {
		const value = props['class:list'];
		delete props['class:list'];
		props['class'] = clsx(props['class'], value);
		if (props['class'] === '') {
			delete props['class'];
		}
	}
	return props;
}

export async function renderComponentToString(
	result: SSRResult,
	displayName: string,
	Component: unknown,
	props: Record<string | number, any>,
	slots: any = {},
	isPage = false,
	route?: RenderRouteInfo,
): Promise<string> {
	let str = '';
	let renderedFirstPageChunk = false;

	// Handle head injection if required. Note that this needs to run early so
	// we can ensure getting a value for `head`.
	let head = '';
	if (isPage && !result.partial && nonAstroPageNeedsHeadInjection(Component)) {
		head += chunkToString(result, maybeRenderHead());
	}

	try {
		const destination: RenderDestination = {
			write(chunk) {
				// Automatic doctype and head insertion for pages
				if (isPage && !result.partial && !renderedFirstPageChunk) {
					renderedFirstPageChunk = true;
					if (!/<!doctype html/i.test(String(chunk))) {
						const doctype = result.compressHTML ? '<!DOCTYPE html>' : '<!DOCTYPE html>\n';
						str += doctype + head;
					}
				}

				// `renderToString` doesn't work with emitting responses, so ignore here
				if (chunk instanceof Response) return;

				str += chunkToString(result, chunk);
			},
		};

		const renderInstance = await renderComponent(result, displayName, Component, props, slots);
		if (containsServerDirective(props)) {
			// This render may be one of the pending slot pre-renders (an island in a
			// component slot in MDX), so awaiting them would wait on itself (#18156).
			// The island's own slots are fully rendered by its `init()`, so their
			// propagators are still collected.
			await bufferPropagatedHead(result, { awaitPendingSlots: false });
		}
		await renderInstance.render(destination);
	} catch (e) {
		// We don't have a lot of information downstream, and upstream we can't catch the error properly
		// So let's add the location here
		if (AstroError.is(e) && !e.loc) {
			e.setLocation({
				file: route?.component,
			});
		}

		throw e;
	}

	return str;
}

export type NonAstroPageComponent = {
	name: string;
	[needsHeadRenderingSymbol]: boolean;
};

function nonAstroPageNeedsHeadInjection(
	pageComponent: any,
): pageComponent is NonAstroPageComponent {
	return !!pageComponent?.[needsHeadRenderingSymbol];
}
