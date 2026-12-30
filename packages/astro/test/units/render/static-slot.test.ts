import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import { removeStaticAstroSlot } from '@astrojs/runtime/_internal/server/render/component.js';
import { FetchState } from '../../../dist/core/fetch/fetch-state.js';
import {
	addAttribute,
	createComponent,
	render,
	renderComponent,
} from '../../../dist/runtime/server/index.js';
import type { AstroComponentFactory } from '@astrojs/runtime/_internal/server/render/index.js';
import { createBasicPipeline, renderThroughMiddleware } from '../test-utils.ts';

describe('removeStaticAstroSlot', () => {
	it('removes default and named static slot wrappers', () => {
		assert.equal(
			removeStaticAstroSlot(
				'<div><astro-static-slot><p>a</p></astro-static-slot><astro-static-slot name="b"><p>b</p></astro-static-slot></div>',
			),
			'<div><p>a</p><p>b</p></div>',
		);
	});

	it('removes wrappers that carry a bare attribute such as a Vue slot scope id', () => {
		assert.equal(
			removeStaticAstroSlot('<astro-static-slot data-v-7ba5bd90-s><p>a</p></astro-static-slot>'),
			'<p>a</p>',
		);
		assert.equal(
			removeStaticAstroSlot(
				'<astro-static-slot name="b" data-v-7ba5bd90-s><p>b</p></astro-static-slot>',
			),
			'<p>b</p>',
		);
	});

	it('removes astro-slot wrappers when the renderer does not support static slots', () => {
		assert.equal(
			removeStaticAstroSlot('<astro-slot name="x"><p>a</p></astro-slot>', false),
			'<p>a</p>',
		);
		assert.equal(
			removeStaticAstroSlot('<astro-static-slot><p>a</p></astro-static-slot>', false),
			'<astro-static-slot><p>a</p></astro-static-slot>',
		);
	});

	it('leaves the quotes of attribute values that contain wrapper-like text intact', () => {
		const html =
			'<a title="<astro-static-slot" href="/a">one</a><img alt=" autofocus onfocus=alert(1) x=" src="/real.png">';
		const $ = cheerio.load(removeStaticAstroSlot(html));
		assert.equal($('a').attr('href'), '/a');
		assert.equal($('img').attr('src'), '/real.png');
		assert.equal($('[onfocus]').length, 0);
	});

	it('leaves the quotes intact when the wrapper-like text has attributes of its own', () => {
		const html =
			'<a title="x <astro-static-slot name=" href="/a">one</a><img alt=" autofocus onfocus=alert(1) x=" src="/real.png">';
		const $ = cheerio.load(removeStaticAstroSlot(html));
		assert.equal($('a').attr('href'), '/a');
		assert.equal($('[onfocus]').length, 0);

		const legacy =
			'<a title="<astro-slot x" href="/a">one</a><img alt=" autofocus onfocus=alert(1) x=" src="/real.png">';
		const $legacy = cheerio.load(removeStaticAstroSlot(legacy, false));
		assert.equal($legacy('a').attr('href'), '/a');
		assert.equal($legacy('[onfocus]').length, 0);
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
				_props: Record<string, any>,
				slots: Record<string, string>,
			) => ({
				html: `<div class="w"><astro-static-slot>${slots.default ?? ''}</astro-static-slot></div>`,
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
});
