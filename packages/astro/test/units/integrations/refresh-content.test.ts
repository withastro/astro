import * as assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { runHookServerSetup } from '../../../dist/integrations/hooks.js';
import { globalContentLayer } from '../../../dist/content/instance.js';
import { globalContentConfigObserver } from '../../../dist/content/utils.js';
import { defaultLogger } from '../test-utils.ts';

import type { AstroConfig } from '../../../dist/types/public/config.js';
import type { RefreshContentOptions } from '../../../dist/types/public/content.js';

type RefreshContent = (options: RefreshContentOptions) => Promise<void>;

const originalGet = globalContentLayer.get;

async function setup() {
	const syncCalls: RefreshContentOptions[] = [];
	(globalContentLayer as any).get = () => ({
		sync: async (options: RefreshContentOptions) => {
			syncCalls.push(options);
		},
	});
	let refreshContent: RefreshContent | undefined;
	await runHookServerSetup({
		config: {
			integrations: [
				{
					name: 'refresher',
					hooks: {
						'astro:server:setup': (params: { refreshContent: RefreshContent }) => {
							refreshContent = params.refreshContent;
						},
					},
				},
			],
		} as unknown as AstroConfig,
		server: {} as any,
		logger: defaultLogger,
	});
	return { syncCalls, refreshContent: refreshContent! };
}

const loadedConfig = {
	status: 'loaded',
	config: { collections: { notes: { type: 'content_layer' } }, digest: 'abc' },
} as any;

describe('refreshContent', () => {
	afterEach(() => {
		(globalContentLayer as any).get = originalGet;
		globalContentConfigObserver.set({ status: 'init' });
	});

	it('syncs when the content config is loaded', async () => {
		const { syncCalls, refreshContent } = await setup();
		globalContentConfigObserver.set(loadedConfig);
		await refreshContent({ loaders: ['note-loader'] });
		assert.deepEqual(syncCalls, [{ loaders: ['note-loader'] }]);
	});

	it('waits for a loading content config and then syncs', async () => {
		const { syncCalls, refreshContent } = await setup();
		globalContentConfigObserver.set({ status: 'loading' });
		const pending = refreshContent({ loaders: ['note-loader'] });
		await Promise.resolve();
		assert.equal(syncCalls.length, 0);
		globalContentConfigObserver.set(loadedConfig);
		await pending;
		assert.deepEqual(syncCalls, [{ loaders: ['note-loader'] }]);
	});

	it('does not sync if the loading content config fails to load', async () => {
		const { syncCalls, refreshContent } = await setup();
		globalContentConfigObserver.set({ status: 'loading' });
		const pending = refreshContent({ loaders: ['note-loader'] });
		globalContentConfigObserver.set({ status: 'error', error: new Error('boom') });
		await pending;
		assert.equal(syncCalls.length, 0);
	});
});
