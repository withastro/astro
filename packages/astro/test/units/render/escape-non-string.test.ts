import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { jsx } from '@astrojs/runtime/jsx-runtime';
import { unescapeHTML } from '@astrojs/runtime/_internal/server/escape.js';
import { renderJSX } from '@astrojs/runtime/_internal/server/jsx.js';
import { renderChild } from '@astrojs/runtime/_internal/server/render/any.js';
import { renderStreaming } from '@astrojs/runtime/_internal/server/render/streaming.js';
import { chunkToString, Fragment } from '@astrojs/runtime/_internal/server/render/common.js';
import { createComponent, render as renderTemplate } from '../../../dist/runtime/server/index.js';
import { createMockResult, createPage, createTestApp } from '../mocks.ts';

async function renderChildToChunks(child: unknown): Promise<unknown[]> {
	const chunks: unknown[] = [];
	await renderChild({ write: (chunk) => chunks.push(chunk) }, child);
	return chunks;
}

const payload = '<script>alert(1)</script>';
const escaped = '&lt;script&gt;alert(1)&lt;/script&gt;';

describe('renderChild escapes non-string objects', () => {
	it('escapes an Error', async () => {
		const chunks = await renderChildToChunks(new Error(payload));
		assert.equal(chunks.join(''), `Error: ${escaped}`);
	});

	it('escapes an object with a custom toString', async () => {
		const chunks = await renderChildToChunks({ toString: () => payload });
		assert.equal(chunks.join(''), escaped);
	});

	it('renders numbers and booleans as text', async () => {
		assert.equal((await renderChildToChunks(42)).join(''), '42');
		assert.equal((await renderChildToChunks(true)).join(''), 'true');
	});

	it('passes a Response through to the destination', async () => {
		const response = new Response('ok');
		const chunks = await renderChildToChunks(response);
		assert.equal(chunks.length, 1);
		assert.equal(chunks[0], response);
	});

	it('passes a Uint8Array through to the destination', async () => {
		const bytes = new TextEncoder().encode(payload);
		const chunks = await renderChildToChunks(bytes);
		assert.equal(chunks.length, 1);
		assert.equal(chunks[0], bytes);
	});

	it('renders an object with a custom toString passed to set:html as raw HTML', async () => {
		const chunks = await renderChildToChunks(unescapeHTML({ toString: () => payload }));
		assert.equal(chunks.join(''), payload);
	});
});

describe('renderJSX escapes non-string children', () => {
	const result = createMockResult({ pathname: '/test' });

	it('escapes a boxed String object', async () => {
		const output = String(await renderJSX(result, new String(payload)));
		assert.equal(output, escaped);
	});

	it('escapes a Buffer', async () => {
		const output = String(await renderJSX(result, Buffer.from(payload)));
		assert.equal(output, escaped);
	});

	it('escapes an object with a custom toString', async () => {
		const output = String(await renderJSX(result, { toString: () => payload }));
		assert.equal(output, escaped);
	});

	it('renders numbers as text', async () => {
		const output = String(await renderJSX(result, 42));
		assert.equal(output, '42');
	});

	it('escapes a boxed String passed to set:text', async () => {
		const vnode = jsx('div', { 'set:text': new String(payload) });
		const output = String(await renderJSX(result, vnode));
		assert.equal(output, `<div>${escaped}</div>`);
	});

	it('renders an object with a custom toString passed to set:html as raw HTML', async () => {
		const vnode = jsx('div', { 'set:html': { toString: () => payload } });
		const output = String(await renderJSX(result, vnode));
		assert.equal(output, `<div>${payload}</div>`);
	});

	it('escapes a string passed to set:text', async () => {
		const vnode = jsx('div', { 'set:text': payload });
		const output = String(await renderJSX(result, vnode));
		assert.equal(output, `<div>${escaped}</div>`);
	});
});

describe('plain objects shaped like JSX nodes are not rendered as elements', () => {
	const result = createMockResult({ pathname: '/test' });
	const jsonNode = () =>
		JSON.parse('{"astro:jsx":true,"type":"img","props":{"src":"x","onerror":"alert(1)"}}');

	it('renders a parsed JSON object as text in JSX', async () => {
		const output = String(await renderJSX(result, jsonNode()));
		assert.equal(output, '[object Object]');
	});

	it('renders a parsed JSON object as text inside a JSX element', async () => {
		const vnode = jsx('p', { children: ['Hello ', jsonNode()] });
		const output = String(await renderJSX(result, vnode));
		assert.equal(output, '<p>Hello [object Object]</p>');
	});

	it('renders a parsed JSON object as text in an .astro template', async () => {
		const page = createComponent(
			() => renderTemplate`<html><body><p>Hello ${jsonNode()}</p></body></html>`,
		);
		const app = createTestApp([createPage(page, { route: '/' })]);
		const response = await app.render(new Request('http://example.com/'));
		const html = await response.text();
		assert.ok(html.includes('<p>Hello [object Object]</p>'), html);
		assert.ok(!html.includes('<img'), html);
	});

	it('still renders real JSX nodes as elements', async () => {
		const output = String(await renderJSX(result, jsx('img', { src: 'x', alt: 'ok' })));
		assert.equal(output, '<img src="x" alt="ok"/>');
	});
});

describe('renderStreaming escapes non-string children of JSX elements', () => {
	const result = createMockResult({ pathname: '/test' });

	async function renderStreamingToString(root: unknown): Promise<string> {
		let output = '';
		await renderStreaming(root, result, {
			write: (chunk) => {
				output += String(chunkToString(result, chunk as any));
			},
		});
		return output;
	}

	it('escapes a Buffer child of an element', async () => {
		const output = await renderStreamingToString(jsx('pre', { children: Buffer.from(payload) }));
		assert.equal(output, `<pre>${escaped}</pre>`);
	});

	it('escapes a Buffer child of an element with attributes', async () => {
		const output = await renderStreamingToString(
			jsx('pre', { id: 'note', children: Buffer.from(payload) }),
		);
		assert.equal(output, `<pre id="note">${escaped}</pre>`);
	});

	it('escapes a Buffer child of a fragment', async () => {
		const output = await renderStreamingToString(
			jsx(Fragment, { children: ['Hello ', Buffer.from(payload)] }),
		);
		assert.equal(output, `Hello ${escaped}`);
	});

	it('escapes a Buffer in an array, a promise, and a function', async () => {
		const buffer = Buffer.from(payload);
		const output = await renderStreamingToString(
			jsx('div', {
				children: [
					jsx('p', { children: [[buffer]] }),
					jsx('p', { children: Promise.resolve(buffer) }),
					jsx('p', { children: () => buffer }),
				],
			}),
		);
		assert.equal(output, `<div><p>${escaped}</p><p>${escaped}</p><p>${escaped}</p></div>`);
	});

	it('escapes a Buffer passed to set:text', async () => {
		const output = await renderStreamingToString(jsx('pre', { 'set:text': Buffer.from(payload) }));
		assert.equal(output, `<pre>${escaped}</pre>`);
	});

	it('renders a Buffer passed to set:html as raw HTML', async () => {
		const output = await renderStreamingToString(jsx('div', { 'set:html': Buffer.from(payload) }));
		assert.equal(output, `<div>${payload}</div>`);
	});

	it('still writes a Uint8Array in an .astro template as raw bytes', async () => {
		const bytes = new TextEncoder().encode('<b>raw</b>');
		const output = await renderStreamingToString(renderTemplate`<div>${bytes}</div>`);
		assert.equal(output, '<div><b>raw</b></div>');
	});
});
