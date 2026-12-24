import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { wrapId } from '../../../dist/core/util.js';
import { astroDevCssPlugin } from '../../../dist/vite-plugin-css/index.js';

describe('dev CSS plugin environments', () => {
	it('applies both plugins to the fallback Astro environment in dev', () => {
		const plugins = astroDevCssPlugin({
			routesList: {} as never,
			command: 'dev',
			cssContentCache: new Map(),
		});

		for (const plugin of plugins) {
			assert.equal(plugin.applyToEnvironment?.({ name: 'astro' } as never), true);
		}
	});

	it('returns per-route CSS modules with an empty source map', async () => {
		const cssId = '/src/styles/global.css';
		const cssMod = { id: cssId, url: cssId, importedModules: new Set(), transformResult: {} };
		const pageMod = { id: 'page', url: 'page', importedModules: new Set([cssMod]) };
		const environment = {
			fetchModule: async () => ({}),
			pluginContainer: { resolveId: async () => ({ id: 'page' }) },
			moduleGraph: { getModuleById: () => pageMod },
		};
		const [plugin] = astroDevCssPlugin({
			routesList: {} as never,
			command: 'dev',
			cssContentCache: new Map([[cssId, 'body { color: red; }']]),
		});
		const load = plugin.load as { handler: (this: unknown, id: string) => Promise<any> };

		const result = await load.handler.call(
			{ environment },
			'\0virtual:astro:dev-css:src/pages/index@_@astro',
		);

		assert.match(result.code, /body \{ color: red; \}/);
		assert.deepEqual(result.map, { mappings: '' });
	});

	it('does not apply either plugin to the Astro environment during builds', () => {
		const plugins = astroDevCssPlugin({
			routesList: {} as never,
			command: 'build',
			cssContentCache: new Map(),
		});

		for (const plugin of plugins) {
			assert.equal(plugin.applyToEnvironment?.({ name: 'astro' } as never), false);
		}
	});
});

/**
 * Tests for the cache key alignment in the dev CSS collection pipeline.
 *
 * The `cssContentCache` in vite-plugin-css stores CSS content keyed by the raw
 * module ID from the transform hook. The load handler must use the same raw ID
 * (not the `wrapId()`-transformed version) when looking up cached content.
 *
 * Virtual modules (prefixed with `\0`) are affected because `wrapId()` transforms
 * the `\0` prefix to `/@id/__x00__`, creating a cache key mismatch if used for lookup.
 *
 * See: https://github.com/withastro/astro/issues/17267
 */
describe('dev CSS cache key alignment for virtual modules', () => {
	it('wrapId transforms null-byte prefix of virtual module IDs', () => {
		const virtualId = '\0virtual:astro:image-styles.css';
		const wrapped = wrapId(virtualId);

		// wrapId replaces \0 with /@id/__x00__
		assert.notEqual(wrapped, virtualId);
		assert.equal(wrapped, '/@id/__x00__virtual:astro:image-styles.css');
	});

	it('wrapId is a no-op for filesystem path IDs', () => {
		const fsId = '/home/user/project/src/pages/index.astro?astro&type=style&index=0&lang.css';
		const wrapped = wrapId(fsId);

		// Filesystem paths don't start with \0, so wrapId is identity
		assert.equal(wrapped, fsId);
	});

	it('cache lookup must use raw ID, not wrapped ID, for virtual modules', () => {
		// Simulates the cssContentCache behavior
		const cache = new Map<string, string>();
		const rawId = '\0virtual:astro:image-styles.css';
		const cssContent = '@layer astro.images { :where([data-astro-image]) { height: auto; } }';

		// Transform hook stores with raw ID
		cache.set(rawId, cssContent);

		// Load handler must look up with raw ID (idKey), not wrapId(rawId) (id)
		const wrappedId = wrapId(rawId);

		// Bug: using wrapped ID causes cache miss
		assert.equal(cache.get(wrappedId), undefined);

		// Fix: using raw ID finds the cached content
		assert.equal(cache.get(rawId), cssContent);
	});
});
