import { AstroJSX, type AstroVNode, isVNode } from '../../jsx-runtime/index.js';
import type { SSRResult } from '../../types.js';
import { escapeStyleText } from './escape.js';
import { escapeHTML, HTMLString, markHTMLString, voidElementNames } from '../../server/index.js';
import { sanitizeElementName, spreadElementAttributes } from './render/util.js';
import { isAstroComponentFactory } from './render/astro/factory.js';
import {
	chunkToString,
	type RenderDestination,
	type RenderDestinationChunk,
} from './render/common.js';
import { renderComponent, renderComponentToString } from './render/component.js';
import { isRenderInstruction, type RenderInstruction } from './render/instruction.js';
import { containsServerDirective } from './render/server-islands.js';
import { mergeSlotInstructions, SlotString, type SlotStringChunk } from './render/slot.js';

const ClientOnlyPlaceholder = 'astro-client-only';

// If the `vnode.type` is a function, we could render it as JSX or as framework components.
// Inside `renderJSXNode`, we first try to render as framework components, and if `renderJSXNode`
// is called again while rendering the component, it's likely that the `astro:jsx` is invoking
// `renderJSXNode` again (loop). In this case, we try to render as JSX instead.
//
// This Symbol is assigned to `vnode.props` to track if it had tried to render as framework components.
// It mutates `vnode.props` to be able to scope to the current render call.
const hasTriedRenderComponentSymbol = Symbol('hasTriedRenderComponent');

export async function renderJSX(result: SSRResult, vnode: any): Promise<any> {
	// eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check
	switch (true) {
		case vnode instanceof HTMLString:
			if (vnode.toString().trim() === '') {
				return '';
			}
			return vnode;
		case typeof vnode === 'string':
			return markHTMLString(escapeHTML(vnode));
		case typeof vnode === 'function':
			return vnode;
		case !vnode && vnode !== 0:
			return '';
		case Array.isArray(vnode): {
			const renderedItems = await Promise.all(vnode.map((v: any) => renderJSX(result, v)));
			// Collect instructions from SlotString items to preserve hydration scripts
			let instructions: RenderInstruction[] | null = null;
			let content = '';
			const chunks: SlotStringChunk[] = [];
			let hasUnresolvedChunks = false;
			for (const item of renderedItems) {
				content += item;
				if (item instanceof SlotString) {
					instructions = mergeSlotInstructions(instructions, item);
					if (item.chunks.length) {
						chunks.push(...item.chunks);
						hasUnresolvedChunks ||= item.chunks.some((part) => typeof part !== 'string');
						continue;
					}
				}
				chunks.push(`${item}`);
			}
			if (instructions || hasUnresolvedChunks) {
				return markHTMLString(
					new SlotString(content, instructions, hasUnresolvedChunks ? chunks : []),
				);
			}
			return markHTMLString(content);
		}
	}

	return renderJSXVNode(result, vnode);
}

async function renderJSXVNode(result: SSRResult, vnode: AstroVNode): Promise<any> {
	if (isVNode(vnode)) {
		// eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check
		switch (true) {
			case !vnode.type: {
				throw new Error(`Unable to render ${result.pathname} because it contains an undefined Component!
Did you forget to import the component or is it possible there is a typo?`);
			}
			case (vnode.type as any) === Symbol.for('astro:fragment'):
				return renderJSX(result, vnode.props.children);
			case isAstroComponentFactory(vnode.type): {
				let props: Record<string, any> = {};
				let slots: Record<string, any> = {};
				for (const [key, value] of Object.entries(vnode.props ?? {})) {
					if (key === 'children' || (value && typeof value === 'object' && value['$$slot'])) {
						slots[key === 'children' ? 'default' : key] = () => renderJSX(result, value);
					} else {
						props[key] = value;
					}
				}
				if (!containsServerDirective(props)) {
					return renderComponentToSlotString(result, vnode.type.name, vnode.type, props, slots);
				}
				// We don't use renderToString because it doesn't contain the server island script handling
				const str = await renderComponentToString(
					result,
					vnode.type.name,
					vnode.type,
					props,
					slots,
				);
				const html = markHTMLString(str);
				return html;
			}
			case !vnode.type && (vnode.type as any) !== 0:
				return '';
			case typeof vnode.type === 'string' &&
				vnode.type !== ClientOnlyPlaceholder &&
				!(vnode.type as string).includes('-'):
				return markHTMLString(await renderElement(result, vnode.type as string, vnode.props ?? {}));
		}

		if (vnode.type) {
			if (typeof vnode.type === 'function' && vnode.props['server:root']) {
				const output = await vnode.type(vnode.props ?? {});
				return await renderJSX(result, output);
			}
			if (typeof vnode.type === 'function') {
				if (vnode.props[hasTriedRenderComponentSymbol]) {
					// omitting compiler-internals from user components
					delete vnode.props[hasTriedRenderComponentSymbol];
					const output = await vnode.type(vnode.props ?? {});
					if (output?.[AstroJSX] || !output) {
						return await renderJSXVNode(result, output);
					} else {
						return;
					}
				} else {
					vnode.props[hasTriedRenderComponentSymbol] = true;
				}
			}

			const { children = null, ...props } = vnode.props ?? {};
			const _slots: Record<string, any> = {
				default: [],
			};
			// For custom HTML elements (string type with hyphen), the `slot` attribute on children
			// is a standard HTML attribute for web component Shadow DOM slot distribution, not an
			// Astro slot assignment. Skip slot extraction to preserve it in the output.
			const isCustomElement =
				typeof vnode.type === 'string' && (vnode.type as string).includes('-');
			function extractSlots(child: any): any {
				if (Array.isArray(child)) {
					return child.map((c) => extractSlots(c));
				}
				if (!isVNode(child)) {
					_slots.default.push(child);
					return;
				}
				if ('slot' in child.props && !isCustomElement) {
					_slots[child.props.slot] = [...(_slots[child.props.slot] ?? []), child];
					delete child.props.slot;
					return;
				}
				_slots.default.push(child);
			}
			extractSlots(children);
			for (const [key, value] of Object.entries(props)) {
				if (value?.['$$slot']) {
					_slots[key] = value;
					delete props[key];
				}
			}
			const slotPromises: Promise<void>[] = [];
			const slots: Record<string, any> = {};
			for (const [key, value] of Object.entries(_slots)) {
				// An empty slot renders to an empty string, which is discarded below anyway.
				if (isEmptySlotContent(value)) continue;
				slotPromises.push(
					renderJSX(result, value).then((output) => {
						if (output.toString().trim().length === 0) return;
						slots[key] = () => output;
					}),
				);
			}
			if (slotPromises.length > 0) {
				await Promise.all(slotPromises);
			}

			if (vnode.type === ClientOnlyPlaceholder && vnode.props['client:only']) {
				return renderComponentToSlotString(
					result,
					vnode.props['client:display-name'] ?? '',
					null,
					props,
					slots,
				);
			}
			return renderComponentToSlotString(
				result,
				typeof vnode.type === 'function' ? vnode.type.name : vnode.type,
				vnode.type,
				props,
				slots,
			);
		}
	}
	// Numbers, Buffers, boxed strings, and other objects are text, so they are escaped like strings.
	return markHTMLString(escapeHTML(`${vnode}`));
}

/** Whether `renderJSX` renders `value` to an empty string without doing any work. */
function isEmptySlotContent(value: unknown): boolean {
	if (Array.isArray(value)) return value.every(isEmptySlotContent);
	return !value && value !== 0;
}

/**
 * Renders a component to a `SlotString` whose once-per-page render instructions (directive,
 * renderer hydration script, and server island runtime) stay unresolved in its `chunks`, at
 * their position. Sibling JSX nodes render concurrently, so resolving them when the component
 * finishes would let a later island claim once-per-page output, like a renderer's hydration
 * script, before an earlier one. Other instructions, and everything inside a `<template>`, are
 * resolved in place.
 */
async function renderComponentToSlotString(
	result: SSRResult,
	displayName: string,
	Component: unknown,
	props: Record<string, any>,
	slots: Record<string, any>,
): Promise<SlotString> {
	let content = '';
	const chunks: SlotStringChunk[] = [];
	const append = (part: Exclude<RenderDestinationChunk, Response>) => {
		// Inside `<template>`, instructions don't consume once-per-page state, so they are
		// resolved while the template depth they depend on is still set.
		if (
			isRenderInstruction(part) &&
			isDeferredInstruction(part) &&
			result._metadata.templateDepth === 0
		) {
			chunks.push(part);
		} else {
			const str = String(chunkToString(result, part));
			content += str;
			chunks.push(str);
		}
	};
	const destination: RenderDestination = {
		write(chunk) {
			if (chunk instanceof Response) return;
			if (chunk instanceof SlotString) {
				for (const instruction of chunk.instructions ?? []) append(instruction);
				if (chunk.chunks.length) for (const part of chunk.chunks) append(part);
				else append(chunk.toString());
			} else {
				append(chunk);
			}
		},
	};
	const renderInstance = await renderComponent(result, displayName, Component, props, slots);
	await renderInstance.render(destination);
	return new SlotString(content, null, chunks);
}

/** Instructions that emit once-per-page output, which must go to the first island in document order. */
function isDeferredInstruction(chunk: RenderInstruction): boolean {
	return (
		chunk.type === 'directive' ||
		chunk.type === 'renderer-hydration-script' ||
		chunk.type === 'server-island-runtime'
	);
}

async function renderElement(
	result: any,
	type: string,
	props: Record<string, any>,
): Promise<string | SlotString> {
	const tag = sanitizeElementName(type);
	const children = props.children;
	if ((children == null || children === '') && voidElementNames.test(tag)) {
		return `<${tag}${spreadElementAttributes(props)}/>`;
	}
	const inner =
		children == null ? '' : await renderJSX(result, prerenderElementChildren(tag, children));
	const open = `<${tag}${spreadElementAttributes(props)}>`;
	const close = `</${tag}>`;
	const html = `${open}${inner}${close}`;
	// Keep the children's unresolved instructions (see `renderComponentToSlotString`).
	return inner instanceof SlotString
		? new SlotString(
				html,
				inner.instructions,
				inner.chunks.length ? [open, ...inner.chunks, close] : [],
			)
		: html;
}

/**
 * Pre-render the children with the given `tag` information
 */
function prerenderElementChildren(tag: string, children: any) {
	// Literal `<style>`/`<script>` content (including content injected by remark/rehype
	// plugins) is collapsed into `set:html` at compile time, so any remaining plain-string
	// children here are dynamic values that should be escaped like other element content.
	// `escapeStyleText` only escapes `<`, preserving quotes CSS commonly relies on while
	// still preventing the value from closing the `<style>` tag early.
	if (typeof children === 'string' && tag === 'style') {
		return markHTMLString(escapeStyleText(children));
	}
	return children;
}
