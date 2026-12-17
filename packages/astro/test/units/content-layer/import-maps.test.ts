import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import nodeFs from 'node:fs';
import { afterEach, describe, it } from 'node:test';
import { COLLECTION_FILES_FILE } from '../../../dist/content/consts.js';
import { ContentLayer } from '../../../dist/content/content-layer.js';
import { globalContentLayer } from '../../../dist/content/instance.js';
import { MutableDataStore } from '../../../dist/content/mutable-data-store.js';
import { getAssetImportsFile, getModulesImportsFile } from '../../../dist/content/paths.js';
import { astroContentVirtualModPlugin } from '../../../dist/content/vite-plugin-content-virtual-mod.js';
import { syncInternal } from '../../../dist/core/sync/index.js';
import { createBasicSettings, createFixture, defaultLogger } from '../test-utils.ts';

function resolveVirtualMod(
	settings: any,
	command: 'serve' | 'build',
	id: string,
): Promise<string | { id: string } | null | undefined> {
	const plugin = astroContentVirtualModPlugin({ settings, fs: nodeFs });
	// @ts-expect-error - mock args are sufficient for this test
	plugin.config?.({}, { command });
	assert.ok(plugin.resolveId && typeof plugin.resolveId === 'object');
	// @ts-expect-error - resolveId does not use Rollup context for these virtual IDs
	return plugin.resolveId.handler.call({}, id);
}

describe('Content Layer - dev and production import map isolation', () => {
	const originalNodeEnv = process.env.NODE_ENV;

	afterEach(() => {
		globalContentLayer.dispose();
		if (originalNodeEnv === undefined) {
			delete process.env.NODE_ENV;
		} else {
			process.env.NODE_ENV = originalNodeEnv;
		}
	});

	it('preserves dev module and asset import maps when a production sync runs (#18778)', async () => {
		const fixture = await createFixture({
			'src/content.config.ts': `export const collections = {
				posts: {
					type: 'content_layer',
					loader: {
						name: 'test-posts',
						load({ store }) {
							store.clear();
							store.set({
								id: 'public',
								data: { title: 'Public' },
								filePath: 'src/data/posts/public.mdx',
								deferredRender: true,
								assetImports: ['./public.png'],
							});
							if (process.env.NODE_ENV !== 'production') {
								store.set({
									id: 'hidden',
									data: { title: 'Hidden' },
									filePath: 'src/data/posts/hidden.mdx',
									deferredRender: true,
									assetImports: ['./hidden.png'],
								});
							}
						},
					},
				},
			};`,
		});

		const settings = await createBasicSettings({ root: fixture.path });

		// 1. Development sync populates both public and hidden entries.
		process.env.NODE_ENV = 'development';
		await syncInternal({
			settings,
			logger: defaultLogger,
			mode: 'development',
			command: 'dev',
			skip: { cleanup: true },
		});

		// 2. A separate production sync runs while the dev server is active.
		process.env.NODE_ENV = 'production';
		await syncInternal({
			settings,
			logger: defaultLogger,
			mode: 'production',
			command: 'sync',
		});

		// 3. Dev plugin must still resolve maps containing the unpublished entry.
		const devModulesResolved = await resolveVirtualMod(
			settings,
			'serve',
			'astro:content-module-imports',
		);
		assert.ok(
			devModulesResolved && typeof devModulesResolved === 'object' && 'id' in devModulesResolved,
			'dev plugin should resolve module imports to a file',
		);
		const devModulesContent = nodeFs.readFileSync(devModulesResolved.id, 'utf-8');
		assert.match(devModulesContent, /src\/data\/posts\/public\.mdx/);
		assert.match(
			devModulesContent,
			/src\/data\/posts\/hidden\.mdx/,
			'production sync must not overwrite the dev module import map',
		);

		const devAssetsResolved = await resolveVirtualMod(settings, 'serve', 'astro:asset-imports');
		assert.ok(
			devAssetsResolved && typeof devAssetsResolved === 'object' && 'id' in devAssetsResolved,
			'dev plugin should resolve asset imports to a file',
		);
		const devAssetsContent = nodeFs.readFileSync(devAssetsResolved.id, 'utf-8');
		assert.match(devAssetsContent, /\.\/public\.png/);
		assert.match(
			devAssetsContent,
			/\.\/hidden\.png/,
			'production sync must not overwrite the dev asset import map',
		);

		// 4. Build plugin must resolve production maps that exclude the unpublished entry.
		const prodModulesResolved = await resolveVirtualMod(
			settings,
			'build',
			'astro:content-module-imports',
		);
		assert.ok(
			prodModulesResolved && typeof prodModulesResolved === 'object' && 'id' in prodModulesResolved,
			'build plugin should resolve module imports to a file',
		);
		assert.notEqual(
			devModulesResolved.id,
			prodModulesResolved.id,
			'dev and production module import maps must use distinct files',
		);
		const prodModulesContent = nodeFs.readFileSync(prodModulesResolved.id, 'utf-8');
		assert.match(prodModulesContent, /src\/data\/posts\/public\.mdx/);
		assert.doesNotMatch(
			prodModulesContent,
			/src\/data\/posts\/hidden\.mdx/,
			'production module import map must exclude hidden entries',
		);

		const prodAssetsResolved = await resolveVirtualMod(settings, 'build', 'astro:asset-imports');
		assert.ok(
			prodAssetsResolved && typeof prodAssetsResolved === 'object' && 'id' in prodAssetsResolved,
			'build plugin should resolve asset imports to a file',
		);
		assert.notEqual(
			devAssetsResolved.id,
			prodAssetsResolved.id,
			'dev and production asset import maps must use distinct files',
		);
		const prodAssetsContent = nodeFs.readFileSync(prodAssetsResolved.id, 'utf-8');
		assert.match(prodAssetsContent, /\.\/public\.png/);
		assert.doesNotMatch(
			prodAssetsContent,
			/\.\/hidden\.png/,
			'production asset import map must exclude hidden assets',
		);
	});

	it('preserves production module and asset import maps when a dev sync runs afterwards', async () => {
		const fixture = await createFixture({
			'src/content.config.ts': `export const collections = {
				posts: {
					type: 'content_layer',
					loader: {
						name: 'test-posts',
						load({ store }) {
							store.clear();
							store.set({
								id: 'public',
								data: { title: 'Public' },
								filePath: 'src/data/posts/public.mdx',
								deferredRender: true,
								assetImports: ['./public.png'],
							});
							if (process.env.NODE_ENV !== 'production') {
								store.set({
									id: 'hidden',
									data: { title: 'Hidden' },
									filePath: 'src/data/posts/hidden.mdx',
									deferredRender: true,
									assetImports: ['./hidden.png'],
								});
							}
						},
					},
				},
			};`,
		});

		const settings = await createBasicSettings({ root: fixture.path });

		// 1. Production build sync writes production maps without hidden entry.
		process.env.NODE_ENV = 'production';
		await syncInternal({
			settings,
			logger: defaultLogger,
			mode: 'production',
			command: 'build',
		});

		// 2. Subsequent dev sync writes dev maps with hidden entry.
		process.env.NODE_ENV = 'development';
		await syncInternal({
			settings,
			logger: defaultLogger,
			mode: 'development',
			command: 'dev',
			skip: { cleanup: true },
		});

		// 3. Production maps must remain untouched by the dev sync.
		const prodModulesResolved = await resolveVirtualMod(
			settings,
			'build',
			'astro:content-module-imports',
		);
		assert.ok(
			prodModulesResolved && typeof prodModulesResolved === 'object' && 'id' in prodModulesResolved,
		);
		const prodModulesContent = nodeFs.readFileSync(prodModulesResolved.id, 'utf-8');
		assert.match(prodModulesContent, /src\/data\/posts\/public\.mdx/);
		assert.doesNotMatch(
			prodModulesContent,
			/src\/data\/posts\/hidden\.mdx/,
			'dev sync must not overwrite the production module import map',
		);

		const prodAssetsResolved = await resolveVirtualMod(settings, 'build', 'astro:asset-imports');
		assert.ok(
			prodAssetsResolved && typeof prodAssetsResolved === 'object' && 'id' in prodAssetsResolved,
		);
		const prodAssetsContent = nodeFs.readFileSync(prodAssetsResolved.id, 'utf-8');
		assert.match(prodAssetsContent, /\.\/public\.png/);
		assert.doesNotMatch(
			prodAssetsContent,
			/\.\/hidden\.png/,
			'dev sync must not overwrite the production asset import map',
		);
	});

	it('ignores dev import map writes when rewriting the collection files', async () => {
		const fixture = await createFixture({});
		const settings = await createBasicSettings({ root: fixture.path });
		settings.config.experimental.collectionMetadata = true;
		nodeFs.mkdirSync(settings.dotAstroDir, { recursive: true });
		const store = await MutableDataStore.fromFile(new URL('data-store.json', settings.dotAstroDir));
		const layer = new ContentLayer({
			settings,
			logger: defaultLogger,
			store,
			// @ts-expect-error - the store write listener only needs a watcher to be present
			watcher: new EventEmitter(),
			// @ts-expect-error - a config that never loads is enough here
			contentConfigObserver: { get: () => ({ status: 'loading' }), subscribe: () => () => {} },
			dev: true,
		});
		const collectionFiles = new URL(COLLECTION_FILES_FILE, settings.dotAstroDir);

		try {
			store.addAssetImports(['./image.png'], 'src/data/posts/post.md');
			await store.writeAssetImports(getAssetImportsFile(settings, true));
			store.addModuleImport('src/data/posts/post.mdx');
			await store.writeModuleImports(getModulesImportsFile(settings, true));
			await new Promise((resolve) => setTimeout(resolve, 100));
			assert.equal(
				nodeFs.existsSync(collectionFiles),
				false,
				'writing the dev import maps must not rewrite the collection files',
			);

			// Other store writes still rewrite them
			store.set('posts', 'post', { id: 'post', data: {} });
			await store.waitUntilSaveComplete();
			await new Promise((resolve) => setTimeout(resolve, 100));
			assert.equal(nodeFs.existsSync(collectionFiles), true);
		} finally {
			layer.dispose();
		}
	});
});
