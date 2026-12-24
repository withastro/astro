import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { astroContentAssetPropagationPlugin } from '../../../dist/content/vite-plugin-content-assets.js';
import { createBasicSettings } from '../test-utils.ts';

describe('astro:content-asset-propagation transform', () => {
	async function transform(id: string, root?: string) {
		const settings = await createBasicSettings({ root });
		const plugin = astroContentAssetPropagationPlugin({ settings }) as any;
		return plugin.transform.handler.call({ environment: { name: 'client' } }, '', id);
	}

	it('imports Markdown entries with the content entry query', async () => {
		const { code } = await transform('/src/content/post.md?astroPropagatedAssets');
		assert.match(code, /import\("\/src\/content\/post\.md\?astroMarkdownContentEntry"\)/);
	});

	it('imports non-Markdown entries by their bare path', async () => {
		const { code } = await transform('/src/content/post.mdx?astroPropagatedAssets');
		assert.match(code, /import\("\/src\/content\/post\.mdx"\)/);
	});

	it('uses distinct asset placeholders that are stable across checkouts', async () => {
		const keys = async (checkout: string, entry: string) => {
			const root = new URL(`./${checkout}/`, import.meta.url);
			const id = new URL(`src/content/${entry}.mdx?astroPropagatedAssets`, root);
			const { code } = await transform(fileURLToPath(id) + id.search, fileURLToPath(root));
			const placeholders = code.match(/@@ASTRO-(?:LINKS|STYLES)@@[a-f0-9]{64}/g);
			assert.equal(placeholders?.length, 2);
			return placeholders;
		};

		const first = await keys('checkout-a', 'first');
		assert.deepEqual(first, await keys('checkout-b', 'first'));
		assert.notDeepEqual(first, await keys('checkout-a', 'second'));
	});
});
