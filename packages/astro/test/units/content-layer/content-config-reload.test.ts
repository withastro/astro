import assert from 'node:assert/strict';
import nodeFs from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
	createServer,
	type HotPayload,
	type RunnableDevEnvironment,
	type ViteDevServer,
} from 'vite';
import { createContentTypesGenerator } from '../../../dist/content/types-generator.js';
import {
	globalContentConfigObserver,
	reloadContentConfigObserver,
} from '../../../dist/content/utils.js';
import { defaultLogger, SpyLogger } from '../test-utils.ts';
import { createMinimalSettings, createTempDir } from './test-helpers.ts';

function createObserver() {
	let ctx: any = { status: 'init' };
	return {
		get: () => ctx,
		set: (next: any) => {
			ctx = next;
		},
		subscribe: () => () => {},
	};
}

function configSource(version: number) {
	return `
		const schema = {
			'~standard': { version: 1, vendor: 'test', validate: () => ({ value: ${version} }) }
		};
		export const collections = { theme: { type: 'data', schema } };
	`;
}

describe('reloadContentConfigObserver', () => {
	const root = createTempDir();
	const configUrl = new URL('./src/content.config.mjs', root);
	let server: ViteDevServer;

	before(async () => {
		nodeFs.mkdirSync(new URL('./src/', root), { recursive: true });
		nodeFs.writeFileSync(configUrl, configSource(1));
		// File watching is disabled so Vite never invalidates the config module on its own,
		// as when a data file change triggers a reload before Vite processes the config change.
		server = await createServer({
			root: root.pathname,
			configFile: false,
			logLevel: 'silent',
			appType: 'custom',
			environments: { astro: { consumer: 'server' } },
			server: { middlewareMode: true, watch: null, ws: false },
		});
	});

	after(async () => {
		await server.close();
		nodeFs.rmSync(root, { recursive: true, force: true });
	});

	it('evaluates the config file version that its digest describes', async () => {
		const settings = createMinimalSettings(root, {
			config: { experimental: { standardSchema: true } },
		});
		const observer = createObserver();
		const load = async () => {
			await reloadContentConfigObserver({
				fs: nodeFs,
				settings,
				environment: server.environments.ssr as RunnableDevEnvironment,
				logger: defaultLogger,
				observer: observer as any,
			});
			const ctx = observer.get();
			assert.equal(ctx.status, 'loaded');
			return ctx.config;
		};

		const first = await load();
		assert.deepEqual(first.collections.theme.schema['~standard'].validate({}), { value: 1 });

		nodeFs.writeFileSync(configUrl, configSource(2));
		const second = await load();
		assert.notEqual(second.digest, first.digest);
		assert.deepEqual(second.collections.theme.schema['~standard'].validate({}), { value: 2 });
	});

	it('reports a disabled validator on reload and keeps the last valid types', async (t) => {
		const logger = new SpyLogger();
		const types = new URL('./.astro/content.d.ts', root);
		const generator = await createContentTypesGenerator({
			fs: nodeFs,
			settings: createMinimalSettings(root, { injectedTypes: [{ filename: 'content.d.ts' }] }),
			contentConfigObserver: globalContentConfigObserver,
			viteServer: server,
			logger,
		});
		t.after(() => globalContentConfigObserver.set({ status: 'init' }));
		nodeFs.writeFileSync(configUrl, `export const collections = { theme: { type: 'data' } };`);
		await generator.init();
		const validTypes = nodeFs.readFileSync(types, 'utf8');
		assert.match(validTypes, /InferCollectionData<ContentConfig, "theme">/);

		let message = '';
		t.mock.method(server.environments.client.hot, 'send', (payload: HotPayload) => {
			if (payload.type === 'error') message = payload.err.message;
		});
		function reload(source: string) {
			nodeFs.writeFileSync(configUrl, source);
			generator.queueEvent({ name: 'change', entry: fileURLToPath(configUrl) });
		}

		reload(configSource(3));
		await t.waitFor(() => assert.match(message, /experimental\.standardSchema/));
		assert.ok(logger.logs.some((log) => log.level === 'error' && log.message === message));
		assert.equal(nodeFs.readFileSync(types, 'utf8'), validTypes);

		reload(`export const collections = { colors: { type: 'data' } };`);
		await t.waitFor(() =>
			assert.match(
				nodeFs.readFileSync(types, 'utf8'),
				/InferCollectionData<ContentConfig, "colors">/,
			),
		);
	});
});
