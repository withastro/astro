import assert from 'node:assert/strict';
import nodeFs from 'node:fs';
import { describe, it, mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MutableDataStore } from '../../../dist/content/mutable-data-store.js';
import {
	getAssetImportsFile,
	getDataStoreFile,
	getModulesImportsFile,
} from '../../../dist/content/paths.js';
import {
	astroContentVirtualModPlugin,
	attachDataStoreInvalidation,
} from '../../../dist/content/vite-plugin-content-virtual-mod.js';
import { createMinimalSettings, createTempDir } from './test-helpers.ts';

/**
 * Creates a minimal mock environment module graph.
 */
function createMockModuleGraph(invalidatedFiles: string[]) {
	return {
		getModuleById: () => null,
		getModulesByFile: (file: string) => [{ file }],
		invalidateModule: (mod: { file?: string }) => {
			if (mod.file) {
				invalidatedFiles.push(mod.file);
			}
		},
	};
}

/**
 * Creates a mock environment with a module graph and HMR channel.
 */
function createMockEnvironment(
	name: string,
	sentMessages: Array<Record<string, unknown>>,
	invalidatedFiles: string[],
) {
	return {
		moduleGraph: createMockModuleGraph(invalidatedFiles),
		hot: {
			send: (...args: unknown[]) => {
				if (typeof args[0] === 'string') {
					sentMessages.push({ channel: name, type: args[0], data: args[1] });
				} else {
					sentMessages.push({ channel: name, ...(args[0] as Record<string, unknown>) });
				}
			},
		},
	};
}

/**
 * Creates a minimal mock ViteDevServer with just enough structure for
 * the content virtual mod plugin's buildStart hook.
 */
function createMockViteDevServer({ includePrerender = false } = {}) {
	const sentMessages: Array<Record<string, unknown>> = [];
	const invalidatedFiles: string[] = [];
	const watchedPaths: string[] = [];
	const watcherListeners = new Map<string, Array<(path: string) => void>>();
	const environments: Record<string, ReturnType<typeof createMockEnvironment>> = {
		ssr: createMockEnvironment('ssr', sentMessages, invalidatedFiles),
		client: createMockEnvironment('client', sentMessages, invalidatedFiles),
	};
	if (includePrerender) {
		environments.prerender = createMockEnvironment('prerender', sentMessages, invalidatedFiles);
	}
	return {
		sentMessages,
		invalidatedFiles,
		watchedPaths,
		environments,
		watcher: {
			add: (path: string) => {
				watchedPaths.push(path);
			},
			on: (event: string, listener: (path: string) => void) => {
				if (!watcherListeners.has(event)) {
					watcherListeners.set(event, []);
				}
				watcherListeners.get(event)!.push(listener);
			},
			emit: (event: string, path: string) => {
				for (const listener of watcherListeners.get(event) ?? []) {
					listener(path);
				}
			},
		},
	};
}

function countClientReloads(server: ReturnType<typeof createMockViteDevServer>) {
	return server.sentMessages.filter((msg) => msg.channel === 'client' && msg.type === 'full-reload')
		.length;
}

describe('astroContentVirtualModPlugin', () => {
	it('loads chunk files through validated virtual modules', async () => {
		const root = createTempDir('content-virtual-mod-chunks-test-');
		const dataStoreDir = new URL('./.astro/data-store/', root);
		const fileName = '0123456789abcdef.txt';
		const contents = 'serialized data\nwith "quotes"';
		await nodeFs.promises.mkdir(dataStoreDir, { recursive: true });
		await nodeFs.promises.writeFile(new URL(fileName, dataStoreDir), contents);
		await nodeFs.promises.writeFile(
			new URL('manifest.json', dataStoreDir),
			JSON.stringify({ entries: [fileName] }),
		);

		const settings = createMinimalSettings(root, {
			config: {
				experimental: {
					collectionStorage: { type: 'chunked', chunkSize: 1024 },
				},
				legacy: {},
			},
		});
		const plugin = astroContentVirtualModPlugin({ settings, fs: nodeFs });
		// @ts-expect-error - mock args are sufficient for this test
		plugin.config?.({}, { command: 'serve' });
		assert.ok(plugin.resolveId && typeof plugin.resolveId === 'object');
		assert.ok(plugin.load && typeof plugin.load === 'object');

		const context = {
			error(message: string) {
				throw new Error(message);
			},
		};
		const chunkId = `astro:data-layer-content-chunk:${fileName}`;
		// @ts-expect-error - mock context supplies the hook behavior this path uses
		const resolvedChunkId = await plugin.resolveId.handler.call(context, chunkId);
		assert.equal(resolvedChunkId, `\0${chunkId}.mjs`);

		// @ts-expect-error - mock context supplies the hook behavior this path uses
		const chunkModule = await plugin.load.handler.call(context, resolvedChunkId);
		assert.deepEqual(chunkModule, {
			code: `export default ${JSON.stringify(contents)}`,
			map: { mappings: '' },
		});

		// @ts-expect-error - mock context supplies the hook behavior this path uses
		const storeModule = await plugin.load.handler.call(context, '\0astro:data-layer-content');
		assert.ok(storeModule && typeof storeModule === 'object' && 'code' in storeModule);
		assert.match(storeModule.code, /astro:data-layer-content-chunk:0123456789abcdef\.txt/);
		assert.doesNotMatch(storeModule.code, /\?raw/);
	});

	it('rejects invalid chunk virtual module IDs', async () => {
		const root = createTempDir('content-virtual-mod-invalid-chunk-test-');
		const settings = createMinimalSettings(root, {
			config: {
				experimental: {
					collectionStorage: { type: 'chunked', chunkSize: 1024 },
				},
				legacy: {},
			},
		});
		const plugin = astroContentVirtualModPlugin({ settings, fs: nodeFs });
		// @ts-expect-error - mock args are sufficient for this test
		plugin.config?.({}, { command: 'serve' });
		assert.ok(plugin.resolveId && typeof plugin.resolveId === 'object');
		assert.ok(plugin.load && typeof plugin.load === 'object');
		const context = {
			error(message: string) {
				throw new Error(message);
			},
		};

		await assert.rejects(
			// @ts-expect-error - mock context supplies the hook behavior this path uses
			plugin.resolveId.handler.call(context, 'astro:data-layer-content-chunk:../../secret.txt'),
			/Invalid data-store chunk/,
		);
		await assert.rejects(
			// @ts-expect-error - mock context supplies the hook behavior this path uses
			plugin.load.handler.call(context, '\0astro:data-layer-content-chunk:../../secret.txt.mjs'),
			/Invalid data-store chunk/,
		);
	});

	describe('data store module in builds', () => {
		const store = [{ collection: 1 }, 'posts'];

		async function loadDataStore(environmentName: string, prerenderer?: unknown) {
			const root = createTempDir('content-virtual-mod-build-store-test-');
			const settings = createMinimalSettings(root, { config: { legacy: {} } });
			if (prerenderer) settings.prerenderer = prerenderer as typeof settings.prerenderer;
			const dataStoreFile = getDataStoreFile(settings, false);
			await nodeFs.promises.mkdir(new URL('./', dataStoreFile), { recursive: true });
			await nodeFs.promises.writeFile(dataStoreFile, JSON.stringify(store));

			const plugin = astroContentVirtualModPlugin({ settings, fs: nodeFs });
			// @ts-expect-error - mock args are sufficient for this test
			plugin.config?.({}, { command: 'build' });
			assert.ok(plugin.load && typeof plugin.load === 'object');
			const context = {
				environment: { name: environmentName },
				error(message: string) {
					throw new Error(message);
				},
			};
			// @ts-expect-error - mock context supplies the hook behavior this path uses
			const result = await plugin.load.handler.call(context, '\0astro:data-layer-content');
			assert.ok(result && typeof result === 'object' && 'code' in result);
			const mod = await import(
				`data:text/javascript;base64,${Buffer.from(result.code).toString('base64')}`
			);
			return { code: result.code, value: mod.default };
		}

		it('reads the store from disk when prerendering with the default prerenderer', async () => {
			const { code, value } = await loadDataStore('prerender');
			assert.match(code, /readFileSync/);
			assert.doesNotMatch(code, /posts/);
			assert.deepEqual(value, store);
		});

		it('inlines the store in the server bundle', async () => {
			const { code, value } = await loadDataStore('ssr');
			assert.doesNotMatch(code, /readFileSync/);
			assert.deepEqual(value, store);
		});

		it('inlines the store when an adapter provides a custom prerenderer', async () => {
			const { code, value } = await loadDataStore('prerender', { name: 'custom' });
			assert.doesNotMatch(code, /readFileSync/);
			assert.deepEqual(value, store);
		});
	});

	it('does not send full-reload to client during buildStart', () => {
		const root = createTempDir('content-virtual-mod-test-');
		const settings = createMinimalSettings(root, {
			config: {
				legacy: {},
			},
		});
		settings.injectedTypes = [];

		const plugin = astroContentVirtualModPlugin({ settings, fs: nodeFs });

		// Simulate Vite's plugin lifecycle: config → configureServer → buildStart
		// @ts-expect-error - mock args are sufficient for this test
		plugin.config?.({}, { command: 'serve' });

		const mockServer = createMockViteDevServer();
		// @ts-expect-error - mock server has enough structure for this test
		plugin.configureServer?.(mockServer);

		// buildStart is where the bug was: it called invalidateDataStore which sent full-reload
		// @ts-expect-error - calling without full Rollup context
		plugin.buildStart?.();

		// Verify no full-reload was sent to the client
		const clientReloads = mockServer.sentMessages.filter(
			(msg) => msg.channel === 'client' && msg.type === 'full-reload',
		);
		assert.equal(
			clientReloads.length,
			0,
			'buildStart should not send full-reload to client during startup',
		);
	});

	it('does not fall back to production import maps in dev when dev maps do not exist', async () => {
		const root = createTempDir('content-virtual-mod-stub-isolation-test-');
		const settings = createMinimalSettings(root, { config: { legacy: {} } });
		await nodeFs.promises.mkdir(settings.dotAstroDir, { recursive: true });
		await nodeFs.promises.writeFile(
			getModulesImportsFile(settings, false),
			'export default new Map([["prod.mdx", () => {}]]);',
		);
		await nodeFs.promises.writeFile(
			getAssetImportsFile(settings, false),
			'export default new Map([["prod.png", {}]]);',
		);

		const devPlugin = astroContentVirtualModPlugin({ settings, fs: nodeFs });
		// @ts-expect-error - mock args are sufficient for this test
		devPlugin.config?.({}, { command: 'serve' });
		assert.ok(devPlugin.resolveId && typeof devPlugin.resolveId === 'object');
		assert.ok(devPlugin.load && typeof devPlugin.load === 'object');

		// @ts-expect-error - mock context is not needed for this path
		const resolvedModules = await devPlugin.resolveId.handler.call(
			{},
			'astro:content-module-imports',
		);
		assert.equal(resolvedModules, '\0astro:content-module-imports');
		// @ts-expect-error - mock context is not needed for this path
		const loadedModules = await devPlugin.load.handler.call({}, resolvedModules);
		assert.ok(loadedModules && typeof loadedModules === 'object' && 'code' in loadedModules);
		assert.equal(loadedModules.code, 'export default new Map()');

		// @ts-expect-error - mock context is not needed for this path
		const resolvedAssets = await devPlugin.resolveId.handler.call({}, 'astro:asset-imports');
		assert.equal(resolvedAssets, '\0astro:asset-imports');
		// @ts-expect-error - mock context is not needed for this path
		const loadedAssets = await devPlugin.load.handler.call({}, resolvedAssets);
		assert.ok(loadedAssets && typeof loadedAssets === 'object' && 'code' in loadedAssets);
		assert.equal(loadedAssets.code, 'export default new Map()');
	});

	it('watches and invalidates the dev asset imports file while ignoring production writes', async (t) => {
		const root = createTempDir('content-virtual-mod-dev-asset-watch-test-');
		const settings = createMinimalSettings(root, { config: { legacy: {} } });
		const devAssetImportsFile = getAssetImportsFile(settings, true);
		const devAssetImportsPath = fileURLToPath(devAssetImportsFile);
		const prodAssetImportsPath = fileURLToPath(getAssetImportsFile(settings, false));
		await nodeFs.promises.mkdir(settings.dotAstroDir, { recursive: true });

		t.mock.timers.enable({ apis: ['Date'], now: 10_000 });
		t.after(() => mock.timers.reset());

		const mockServer = createMockViteDevServer();
		const plugin = astroContentVirtualModPlugin({ settings, fs: nodeFs });
		// @ts-expect-error - mock args are sufficient for this test
		plugin.config?.({}, { command: 'serve' });
		// @ts-expect-error - mock server has enough structure for this test
		plugin.configureServer?.(mockServer);
		// @ts-expect-error - calling without full Rollup context
		plugin.buildStart?.();

		assert.ok(
			mockServer.watchedPaths.includes(devAssetImportsPath),
			'buildStart should watch the dev asset imports file',
		);
		assert.ok(
			!mockServer.watchedPaths.includes(prodAssetImportsPath),
			'buildStart must not watch the production asset imports file',
		);

		mockServer.invalidatedFiles.length = 0;

		// A production sync changing content-assets.mjs must not trigger dev invalidation.
		mockServer.watcher.emit('change', prodAssetImportsPath);
		assert.equal(mockServer.invalidatedFiles.length, 0);

		// A direct store write to dev-content-assets.mjs invalidates dev and suppresses its echo.
		const store = await MutableDataStore.fromFile(getDataStoreFile(settings, true));
		// @ts-expect-error - mock server has enough structure for this test
		attachDataStoreInvalidation(store, mockServer, settings);
		store.set('posts', 'one', {
			id: 'one',
			data: {},
			filePath: 'src/content/posts/one.md',
			assetImports: ['./pic.png'],
		});
		await store.writeAssetImports(devAssetImportsFile);
		const countAfterDirectWrite = mockServer.invalidatedFiles.filter(
			(f) => f === devAssetImportsPath,
		).length;
		assert.ok(countAfterDirectWrite > 0, 'writing dev asset imports should invalidate it');

		mockServer.watcher.emit('change', devAssetImportsPath);
		assert.equal(
			mockServer.invalidatedFiles.filter((f) => f === devAssetImportsPath).length,
			countAfterDirectWrite,
			'watcher echo for dev asset imports should be skipped',
		);

		// Outside the echo window, an external change to dev-content-assets.mjs invalidates again.
		t.mock.timers.tick(5_000);
		mockServer.watcher.emit('change', devAssetImportsPath);
		assert.ok(
			mockServer.invalidatedFiles.filter((f) => f === devAssetImportsPath).length >
				countAfterDirectWrite,
			'later dev asset imports change should invalidate',
		);
	});
});

describe('attachDataStoreInvalidation', () => {
	it('invalidates on store writes without a watcher event, and skips the watcher echo (#17335)', async (t) => {
		const root = createTempDir('content-data-store-invalidation-test-');
		const settings = createMinimalSettings(root, { config: { legacy: {} } });
		const dataStoreFile = getDataStoreFile(settings, true);
		const dataStorePath = fileURLToPath(dataStoreFile);
		await nodeFs.promises.mkdir(settings.dotAstroDir, { recursive: true });

		// Mock only Date so the direct-invalidation echo window can be advanced
		// without waiting; the store's debounce timers stay real.
		t.mock.timers.enable({ apis: ['Date'], now: 10_000 });
		t.after(() => mock.timers.reset());

		const mockServer = createMockViteDevServer();
		const plugin = astroContentVirtualModPlugin({ settings, fs: nodeFs });
		// @ts-expect-error - mock args are sufficient for this test
		plugin.config?.({}, { command: 'serve' });
		// @ts-expect-error - mock server has enough structure for this test
		plugin.configureServer?.(mockServer);

		const store = await MutableDataStore.fromFile(dataStoreFile);
		// @ts-expect-error - mock server has enough structure for this test
		attachDataStoreInvalidation(store, mockServer, settings);

		// A content change is written to the data store. No watcher event is
		// emitted, simulating platforms where the watcher misses the atomic
		// rename (the Windows failure mode in #17335).
		store.set('dogs', 'beagle', { id: 'beagle', data: { breed: 'Beagle' } });
		await store.waitUntilSaveComplete();

		assert.equal(countClientReloads(mockServer), 1, 'the store write should trigger a reload');
		const contentChanged = mockServer.sentMessages.filter(
			(msg) => msg.channel === 'ssr' && msg.type === 'astro:content-changed',
		);
		assert.equal(contentChanged.length, 1, 'the SSR runner should be told content changed');

		// The watcher observes the same write shortly afterwards: that echo must
		// not reload clients a second time.
		mockServer.watcher.emit('change', dataStorePath);
		assert.equal(countClientReloads(mockServer), 1, 'the watcher echo should be skipped');

		// A watcher event well outside the echo window (e.g. another process
		// wrote the store) still invalidates: the fallback path is preserved.
		t.mock.timers.tick(5_000);
		mockServer.watcher.emit('change', dataStorePath);
		assert.equal(countClientReloads(mockServer), 2, 'a later external change should reload');
	});

	it('skips the client reload for writes during initial sync, but not after (#18568)', async (t) => {
		const root = createTempDir('content-data-store-initial-sync-test-');
		const settings = createMinimalSettings(root, { config: { legacy: {} } });
		const dataStoreFile = getDataStoreFile(settings, true);
		await nodeFs.promises.mkdir(settings.dotAstroDir, { recursive: true });

		t.mock.timers.enable({ apis: ['Date'], now: 10_000 });
		t.after(() => mock.timers.reset());

		const mockServer = createMockViteDevServer();
		const plugin = astroContentVirtualModPlugin({ settings, fs: nodeFs });
		// @ts-expect-error - mock args are sufficient for this test
		plugin.config?.({}, { command: 'serve' });
		// @ts-expect-error - mock server has enough structure for this test
		plugin.configureServer?.(mockServer);

		let initialSync = true;
		const store = await MutableDataStore.fromFile(dataStoreFile);
		// @ts-expect-error - mock server has enough structure for this test
		attachDataStoreInvalidation(store, mockServer, settings, {
			shouldNotifyClient: () => !initialSync,
		});

		store.set('dogs', 'beagle', { id: 'beagle', data: { breed: 'Beagle' } });
		await store.waitUntilSaveComplete();

		assert.equal(countClientReloads(mockServer), 0, 'initial sync should not reload the client');
		const contentChanged = mockServer.sentMessages.filter(
			(msg) => msg.channel === 'ssr' && msg.type === 'astro:content-changed',
		);
		assert.equal(contentChanged.length, 1, 'initial sync should still invalidate the server');

		initialSync = false;
		t.mock.timers.tick(5_000);
		store.set('dogs', 'poodle', { id: 'poodle', data: { breed: 'Poodle' } });
		await store.waitUntilSaveComplete();

		assert.equal(countClientReloads(mockServer), 1, 'writes after startup should reload');
	});

	it('invalidates the prerender environment when it exists (#17991)', async (t) => {
		const root = createTempDir('content-data-store-prerender-invalidation-test-');
		const settings = createMinimalSettings(root, { config: { legacy: {} } });
		const dataStoreFile = getDataStoreFile(settings, true);
		await nodeFs.promises.mkdir(settings.dotAstroDir, { recursive: true });

		t.mock.timers.enable({ apis: ['Date'], now: 10_000 });
		t.after(() => mock.timers.reset());

		const mockServer = createMockViteDevServer({ includePrerender: true });
		const plugin = astroContentVirtualModPlugin({ settings, fs: nodeFs });
		// @ts-expect-error - mock args are sufficient for this test
		plugin.config?.({}, { command: 'serve' });
		// @ts-expect-error - mock server has enough structure for this test
		plugin.configureServer?.(mockServer);

		const store = await MutableDataStore.fromFile(dataStoreFile);
		// @ts-expect-error - mock server has enough structure for this test
		attachDataStoreInvalidation(store, mockServer, settings);

		store.set('dogs', 'poodle', { id: 'poodle', data: { breed: 'Poodle' } });
		await store.waitUntilSaveComplete();

		const prerenderChanged = mockServer.sentMessages.filter(
			(msg) => msg.channel === 'prerender' && msg.type === 'astro:content-changed',
		);
		assert.equal(
			prerenderChanged.length,
			1,
			'the prerender environment should receive astro:content-changed',
		);

		const ssrChanged = mockServer.sentMessages.filter(
			(msg) => msg.channel === 'ssr' && msg.type === 'astro:content-changed',
		);
		assert.equal(ssrChanged.length, 1, 'the SSR environment should also receive the signal');
	});
});
