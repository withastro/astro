import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AstroJSX } from '@astrojs/runtime/jsx-runtime';
import { renderJSX } from '@astrojs/runtime/_internal/server/jsx.js';
import { chunkToString } from '@astrojs/runtime/_internal/server/render/common.js';
import { getDefaultClientDirectives } from '@astrojs/runtime/_internal/core/client-directive/default.js';
import { createRenderInstruction } from '@astrojs/runtime/_internal/server/render/instruction.js';
import {
	createComponent,
	render,
	renderHead,
	renderSlot,
	templateEnter,
	templateExit,
} from '../../../dist/runtime/server/index.js';
import type { SSRResult } from '../../../dist/types/public/internal.js';

function createMockResult(renderers: any[]): SSRResult {
	return {
		pathname: '/test',
		renderers,
		clientDirectives: getDefaultClientDirectives(),
		compressHTML: false,
		partial: false,
		cancelled: false,
		resolve: async (s: string) => s,
		_metadata: {
			propagators: new Set(),
			hasHydrationScript: false,
			hasDirectives: new Set(),
			hasRenderedHead: false,
			hasRenderedServerIslandRuntime: false,
			rendererSpecificHydrationScripts: new Set(),
			renderedScripts: new Set(),
			templateDepth: 0,
			extraHead: [],
		},
		styles: new Set([{ props: {}, children: '.page{}' }]),
		scripts: new Set(),
		links: new Set(),
	} as unknown as SSRResult;
}

const testRenderer = {
	name: 'test-renderer',
	clientEntrypoint: '/client.js',
	ssr: {
		check: async () => true,
		renderToStaticMarkup: async (Component: unknown, props: Record<string, any>) => {
			// The first island in document order finishes rendering last.
			if (Component === Slow) await new Promise((r) => setTimeout(r, 20));
			return { html: `<p>${props.name}<script>uses-bootstrap</script></p>` };
		},
		renderHydrationScript: () => '<script>bootstrap</script>',
	},
};

function Slow() {}
function Fast() {}

function island(type: any, name: string) {
	return {
		type,
		props: {
			name,
			'client:load': true,
			'client:component-path': `/src/${name}.jsx`,
			'client:component-export': 'default',
			'client:component-hydration': '',
		},
		[AstroJSX]: true,
	};
}

describe('renderJSX hydration script order', () => {
	it('emits the renderer hydration script before the first island when a later sibling finishes first', async () => {
		const result = createMockResult([testRenderer]);

		const output = await renderJSX(result, [island(Slow, 'first'), island(Fast, 'second')]);
		const html = String(chunkToString(result, output));

		assert.equal(html.split('<script>bootstrap</script>').length, 2, 'bootstrap emitted once');
		assert.ok(html.includes('<p>first'), 'first island rendered');
		assert.ok(
			html.indexOf('<script>bootstrap</script>') < html.indexOf('<p>first'),
			'bootstrap precedes the first island',
		);
	});

	it('keeps scripts inside <template> from deduplicating later copies', async () => {
		const script = createRenderInstruction({
			type: 'script',
			id: 'shared',
			content: '<script>shared</script>',
		});
		const InTemplate = createComponent((result: any) => {
			return render`<template>${templateEnter(result)}${script}${templateExit(result)}</template>`;
		});
		const Outside = createComponent(() => {
			return render`<div>${script}</div>`;
		});
		const result = createMockResult([]);

		const output = await renderJSX(result, [
			{ type: InTemplate, props: {}, [AstroJSX]: true },
			{ type: Outside, props: {}, [AstroJSX]: true },
		]);
		const html = String(chunkToString(result, output));

		assert.equal(
			html,
			'<template><script>shared</script></template><div><script>shared</script></div>',
		);
		assert.equal(result._metadata.templateDepth, 0);
	});

	it('keeps head and hydration output of a JSX-rendered layout in place', async () => {
		const Layout = createComponent((result: any, _props: any, slots: any) => {
			return render`<!DOCTYPE html><html><head><title>t</title>${renderHead()}</head><body>${renderSlot(result, slots.default)}</body></html>`;
		});
		const result = createMockResult([testRenderer]);

		const output = await renderJSX(result, {
			type: Layout,
			props: { children: island(Fast, 'inner') },
			[AstroJSX]: true,
		});
		const html = String(chunkToString(result, output));

		assert.ok(
			html.startsWith('<!DOCTYPE html><html><head><title>t</title><style>.page{}</style></head>'),
			html,
		);
		assert.ok(html.indexOf('<body>') < html.indexOf('<script>bootstrap</script>'), html);
		assert.ok(html.indexOf('<body>') < html.indexOf('<astro-island'), html);
	});
});
