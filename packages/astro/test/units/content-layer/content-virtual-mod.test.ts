import assert from 'node:assert/strict';
import nodeFs from 'node:fs';
import { describe, it, mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MutableDataStore } from '../../../dist/content/mutable-data-store.js';
import { getDataStoreFile } from '../../../dist/content/paths.js';
import {
	astroContentVirtualModPlugin,
	attachDataStoreInvalidation,
	stringifyLargeString,
} from '../../../dist/content/vite-plugin-content-virtual-mod.js';
import { createMinimalSettings, createTempDir } from './test-helpers.ts';

/**
 * Creates a minimal mock environment module graph.
 */
function createMockModuleGraph() {
	return {
		getModuleById: () => null,
		getModulesByFile: () => null,
		invalidateModule: () => {},
	};
}

/**
 * Creates a mock environment with a module graph and HMR channel.
 */
function createMockEnvironment(name: string, sentMessages: Array<Record<string, unknown>>) {
	return {
		moduleGraph: createMockModuleGraph(),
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
	const watcherListeners = new Map<string, Array<(path: string) => void>>();
	const environments: Record<string, ReturnType<typeof createMockEnvironment>> = {
		ssr: createMockEnvironment('ssr', sentMessages),
		client: createMockEnvironment('client', sentMessages),
	};
	if (includePrerender) {
		environments.prerender = createMockEnvironment('prerender', sentMessages);
	}
	return {
		sentMessages,
		environments,
		watcher: {
			add: () => {},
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

	it('loads non-chunked data store with unicode and escaped characters', async () => {
		const root = createTempDir('content-virtual-mod-data-store-test-');
		const settings = createMinimalSettings(root, { config: { legacy: {} } });
		const dataStoreFile = getDataStoreFile(settings, true);
		await nodeFs.promises.mkdir(settings.dotAstroDir, { recursive: true });

		const store = await MutableDataStore.fromFile(dataStoreFile);
		store.set('posts', 'unicode', {
			id: 'unicode',
			data: { title: 'नमस्ते 😀 "quoted"\n\\slash' },
		});
		await store.waitUntilSaveComplete();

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
		// @ts-expect-error - mock context supplies the hook behavior this path uses
		const resolvedId = await plugin.resolveId.handler.call(context, 'astro:data-layer-content');
		assert.ok(typeof resolvedId === 'string');
		// @ts-expect-error - mock context supplies the hook behavior this path uses
		const mod = await plugin.load.handler.call(context, resolvedId);
		assert.ok(mod && typeof mod === 'object' && 'code' in mod);
		assert.ok(mod.code.startsWith('export default JSON.parse('));
		const jsonArg = mod.code.slice('export default JSON.parse('.length, -1);
		assert.equal(JSON.parse(jsonArg), await nodeFs.promises.readFile(dataStoreFile, 'utf-8'));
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

describe('stringifyLargeString', () => {
	it('handles empty and small strings identically to JSON.stringify', () => {
		assert.equal(stringifyLargeString(''), JSON.stringify(''));
		assert.equal(stringifyLargeString('', 1), JSON.stringify(''));
		assert.equal(stringifyLargeString('hello'), JSON.stringify('hello'));
	});

	it('matches JSON.stringify across slice boundaries with escaping-sensitive content', () => {
		const sample = 'line1\n"quoted"\\backslash\t\u0000\u001fअहम्😀中文';
		const input = sample.repeat(5);
		for (const sliceLength of [1, 2, 3, 7, 16, 64]) {
			const actual = stringifyLargeString(input, sliceLength);
			assert.equal(actual, JSON.stringify(input), `mismatch for sliceLength=${sliceLength}`);
			assert.equal(JSON.parse(actual), input);
		}
	});

	it('never splits UTF-16 surrogate pairs at slice boundaries', () => {
		const input = 'a😀b😀c';
		// Boundary at index 2 lands directly between the high and low surrogate of the first '😀'
		assert.equal(stringifyLargeString(input, 2), JSON.stringify(input));
		assert.equal(JSON.parse(stringifyLargeString(input, 2)), input);
		// sliceLength=1 forces a boundary after every code unit unless surrogate pair is kept together
		assert.equal(stringifyLargeString(input, 1), JSON.stringify(input));
		assert.equal(JSON.parse(stringifyLargeString(input, 1)), input);
	});

	it('preserves lone surrogates identically to JSON.stringify', () => {
		const input = 'x\ud800y\udc00z\ud800\ud800';
		for (const sliceLength of [1, 2, 3]) {
			assert.equal(stringifyLargeString(input, sliceLength), JSON.stringify(input));
		}
	});

	it('serializes strings exceeding the default slice length', () => {
		const input = 'अ'.repeat(2 ** 24 + 1024);
		const actual = stringifyLargeString(input);
		assert.equal(JSON.parse(actual), input);
	});

	it('throws RangeError for non-positive sliceLength', () => {
		assert.throws(() => stringifyLargeString('abc', 0), RangeError);
		assert.throws(() => stringifyLargeString('abc', -4), RangeError);
	});
});
