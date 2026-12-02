import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderJSX } from '@astrojs/runtime/_internal/server/jsx.js';
import { chunkToString } from '@astrojs/runtime/_internal/server/render/common.js';
import { getDefaultClientDirectives } from '@astrojs/runtime/_internal/core/client-directive/default.js';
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
		},
	} as unknown as SSRResult;
}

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
		['astro:jsx']: true,
	};
}

describe('renderJSX hydration script order', () => {
	it('emits the renderer hydration script before the first island when a later sibling finishes first', async () => {
		const renderer = {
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
		const result = createMockResult([renderer]);

		const output = await renderJSX(result, [island(Slow, 'first'), island(Fast, 'second')]);
		const html = String(chunkToString(result, output));

		assert.equal(html.split('<script>bootstrap</script>').length, 2, 'bootstrap emitted once');
		assert.ok(html.includes('<p>first'), 'first island rendered');
		assert.ok(
			html.indexOf('<script>bootstrap</script>') < html.indexOf('<p>first'),
			'bootstrap precedes the first island',
		);
	});
});
