import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import {
	markStaticSlots,
	removeStaticAstroSlot,
} from '@astrojs/runtime/_internal/server/render/component.js';
import { FetchState } from '../../../dist/core/fetch/fetch-state.js';
import {
	addAttribute,
	createComponent,
	render,
	renderComponent,
	unescapeHTML,
} from '../../../dist/runtime/server/index.js';
import type { AstroComponentFactory } from '@astrojs/runtime/_internal/server/render/index.js';
import { createBasicPipeline, renderThroughMiddleware } from '../test-utils.ts';

describe('removeStaticAstroSlot', () => {
	// Renders each slot the way the built-in renderers do: the slot HTML inside a wrapper element.
	function renderStaticSlot(
		slots: Record<string, string>,
		template: (children: Record<string, string>) => string,
	) {
		const staticSlots = markStaticSlots(slots);
		return { html: template(staticSlots.children), staticSlots };
	}

	it('starts each slot with a marker that carries a random token', () => {
		const a = markStaticSlots({ default: '<p>a</p>', b: '<p>b</p>', c: undefined as any });
		const b = markStaticSlots({ default: '<p>a</p>' });
		assert.notEqual(a.token, b.token);
		assert.deepEqual(a.values, ['<p>a</p>', '<p>b</p>']);
		assert.equal(String(a.children.default), `<!--astro-slot:${a.token}:0--><p>a</p>`);
		assert.equal(String(a.children.b), `<!--astro-slot:${a.token}:1--><p>b</p>`);
		assert.equal(a.children.c, undefined);
	});

	it('removes default and named static slot wrappers', () => {
		const { html, staticSlots } = renderStaticSlot(
			{ default: '<p>a</p>', b: '<p>b</p>' },
			(c) =>
				`<div><astro-static-slot>${c.default}</astro-static-slot><astro-static-slot name="b">${c.b}</astro-static-slot></div>`,
		);
		assert.equal(removeStaticAstroSlot(html, staticSlots), '<div><p>a</p><p>b</p></div>');
	});

	it('removes the wrappers of a slot rendered more than once', () => {
		const { html, staticSlots } = renderStaticSlot(
			{ default: '<p>a</p>' },
			(c) =>
				`<astro-static-slot>${c.default}</astro-static-slot><astro-static-slot>${c.default}</astro-static-slot>`,
		);
		assert.equal(removeStaticAstroSlot(html, staticSlots), '<p>a</p><p>a</p>');
	});

	it('removes wrappers that carry a bare attribute such as a Vue slot scope id', () => {
		const { html, staticSlots } = renderStaticSlot(
			{ default: '<p>a</p>', b: '<p>b</p>' },
			(c) =>
				`<astro-static-slot data-v-7ba5bd90-s>${c.default}</astro-static-slot><astro-static-slot name="b" data-v-7ba5bd90-s>${c.b}</astro-static-slot>`,
		);
		assert.equal(removeStaticAstroSlot(html, staticSlots), '<p>a</p><p>b</p>');
	});

	it('removes astro-slot wrappers when the renderer does not support static slots', () => {
		const legacy = renderStaticSlot(
			{ x: '<p>a</p>' },
			(c) => `<astro-slot name="x">${c.x}</astro-slot>`,
		);
		assert.equal(removeStaticAstroSlot(legacy.html, legacy.staticSlots, false), '<p>a</p>');

		const other = renderStaticSlot(
			{ default: '<p>a</p>' },
			(c) => `<astro-static-slot>${c.default}</astro-static-slot>`,
		);
		assert.equal(
			removeStaticAstroSlot(other.html, other.staticSlots, false),
			'<astro-static-slot><p>a</p></astro-static-slot>',
		);
	});

	it('removes the marker when the renderer inserts slot HTML without a wrapper', () => {
		const { html, staticSlots } = renderStaticSlot(
			{ default: '<p>a</p>' },
			(c) => `<div>${c.default}</div>`,
		);
		assert.equal(removeStaticAstroSlot(html, staticSlots), '<div><p>a</p></div>');
	});

	it('keeps a wrapper whose content is not the marked slot HTML', () => {
		const { html, staticSlots } = renderStaticSlot(
			{ default: '<p>a</p>' },
			(c) => `<astro-static-slot>${c.default}<p>b</p></astro-static-slot>`,
		);
		assert.equal(
			removeStaticAstroSlot(html, staticSlots),
			'<astro-static-slot><p>a</p><p>b</p></astro-static-slot>',
		);
	});

	it('keeps wrappers whose marker carries a different token', () => {
		const { html } = renderStaticSlot(
			{ default: '<p>a</p>' },
			(c) => `<astro-static-slot>${c.default}</astro-static-slot>`,
		);
		const other = markStaticSlots({ default: '<p>a</p>' });
		assert.equal(removeStaticAstroSlot(html, other), html);
	});

	it('keeps wrapper tags in script content and attribute values', () => {
		const content =
			'<script type="application/ld+json">{"name":"</scr</astro-static-slot>ipt><img src=x onerror=alert(1)>"}</script>' +
			'<a href="java</astro-static-slot>script:alert(1)">x</a><a title="<astro-static-slot>">y</a><astro-static-slot></astro-static-slot>';
		const outside = renderStaticSlot({}, () => content);
		assert.equal(removeStaticAstroSlot(outside.html, outside.staticSlots), content);

		const inside = renderStaticSlot(
			{ default: content },
			(c) => `<astro-static-slot>${c.default}</astro-static-slot>`,
		);
		assert.equal(removeStaticAstroSlot(inside.html, inside.staticSlots), content);
	});

	it('leaves the quotes of attribute values that contain wrapper-like text intact', () => {
		const content =
			'<a title="<astro-static-slot" href="/a">one</a><img alt=" autofocus onfocus=alert(1) x=" src="/real.png">';
		const { html, staticSlots } = renderStaticSlot(
			{ default: content },
			(c) => `<astro-static-slot>${c.default}</astro-static-slot>`,
		);
		const $ = cheerio.load(removeStaticAstroSlot(html, staticSlots));
		assert.equal($('a').attr('href'), '/a');
		assert.equal($('img').attr('src'), '/real.png');
		assert.equal($('[onfocus]').length, 0);
	});
});

describe('framework components with static slots', () => {
	const Wrap = Object.assign(() => {}, { isWrap: true });

	const renderer = {
		name: 'test-renderer',
		ssr: {
			check: async (Component: unknown) => Component === Wrap,
			renderToStaticMarkup: async (
				_Component: unknown,
				props: Record<string, any>,
				slots: Record<string, string>,
			) => ({
				html: `<div class="w">${props.script ? `<script type="application/ld+json">${props.script}</script>` : ''}<astro-static-slot>${slots.default ?? ''}</astro-static-slot></div>`,
			}),
			supportsAstroStaticSlot: true,
		},
	};

	async function renderPage(Page: AstroComponentFactory): Promise<string> {
		const pipeline = createBasicPipeline({ renderers: [renderer as any] });
		const state = new FetchState(pipeline.manifest, new Request('http://example.com/'));
		state.routeData = {
			type: 'page',
			pathname: '/index',
			component: 'src/pages/index.astro',
			params: {},
		} as any;
		state.pathname = '/index';
		const response = await renderThroughMiddleware(state, { default: Page });
		return response.text();
	}

	it('keeps dynamic attribute values in slotted content intact', async () => {
		const t1 = '<astro-static-slot';
		const t2 = ' autofocus tabindex=1 onfocus=alert(1) x=';
		const Page = createComponent((result: any) => {
			return render`${renderComponent(
				result,
				'Wrap',
				Wrap,
				{},
				{
					default: () =>
						render`<a${addAttribute(t1, 'title')} href="/a">one</a><img${addAttribute(t2, 'alt')} src="/real.png">`,
				},
			)}`;
		});

		const html = await renderPage(Page);
		const $ = cheerio.load(html);
		assert.equal($('astro-static-slot').length, 0);
		assert.equal($('.w > a').attr('title'), t1);
		assert.equal($('.w > a').attr('href'), '/a');
		assert.equal($('.w > img').attr('alt'), t2);
		assert.equal($('.w > img').attr('src'), '/real.png');
		assert.equal($('[onfocus]').length, 0);
	});

	it('keeps wrapper-like text in the component output intact', async () => {
		const script = '{"name":"</scr</astro-static-slot>ipt><img src=x onerror=alert(1)>"}';
		const Page = createComponent((result: any) => {
			return render`${renderComponent(result, 'Wrap', Wrap, { script }, {})}`;
		});

		const html = await renderPage(Page);
		assert.ok(html.includes(`<script type="application/ld+json">${script}</script>`));
		const $ = cheerio.load(html);
		assert.equal($('[onerror]').length, 0);
	});

	it('keeps wrapper-like text in slotted HTML intact', async () => {
		const link = '<a href="java</astro-static-slot>script:alert(1)">x</a>';
		const Page = createComponent((result: any) => {
			return render`${renderComponent(
				result,
				'Wrap',
				Wrap,
				{},
				{ default: () => render`${unescapeHTML(link)}` },
			)}`;
		});

		const html = await renderPage(Page);
		const $ = cheerio.load(html);
		assert.equal($('astro-static-slot').length, 0);
		assert.equal($('.w > a').attr('href'), 'java</astro-static-slot>script:alert(1)');
		assert.ok(!html.includes('<!--astro-slot:'));
	});
});
