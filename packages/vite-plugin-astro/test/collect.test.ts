import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ensureModulesLoaded } from '../dist/internal/vite-plugin-css/collect.js';

function node(id: string, fields: Record<string, unknown> = {}) {
	return {
		id,
		url: id,
		importedModules: new Set<any>(),
		transformResult: null,
		lastInvalidationTimestamp: 0,
		lastHMRTimestamp: 0,
		...fields,
	};
}

function fakeEnv() {
	const fetched: string[] = [];
	return {
		fetched,
		env: {
			fetchModule: async (id: string) => {
				fetched.push(id);
				return {};
			},
		} as any,
	};
}

describe('ensureModulesLoaded', () => {
	it('fetches imported modules that have never been transformed', async () => {
		const page = node('/page.astro', { transformResult: { code: '' } });
		page.importedModules.add(node('/component.astro'));
		const { env, fetched } = fakeEnv();

		await ensureModulesLoaded(env, page as any);

		assert.deepEqual(fetched, ['/component.astro']);
	});

	it('does not fetch imported modules invalidated since their last transform', async () => {
		const page = node('/page.astro', { transformResult: { code: '' } });
		const runtime = node('/runtime.js', { lastHMRTimestamp: 1 });
		const store = node('\0astro:data-layer-content', { lastInvalidationTimestamp: 1 });
		page.importedModules.add(runtime);
		runtime.importedModules.add(store);
		const { env, fetched } = fakeEnv();

		await ensureModulesLoaded(env, page as any);

		assert.deepEqual(fetched, []);
	});
});
