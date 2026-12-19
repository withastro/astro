import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ensureModulesLoaded } from '../dist/internal/vite-plugin-css/collect.js';

function node(id: string, fields: Record<string, unknown> = {}): any {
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

function fakeEnv(nodes: any[]) {
	const fetched: string[] = [];
	return {
		fetched,
		env: {
			// Like Vite's `fetchModule`, transforming a module stores its transform on the node.
			fetchModule: async (id: string) => {
				fetched.push(id);
				const mod = nodes.find((n) => n.id === id);
				if (mod) mod.transformResult = { code: '' };
				return {};
			},
		} as any,
	};
}

describe('ensureModulesLoaded', () => {
	it('fetches imported modules that have never been transformed, and keeps their transform', async () => {
		const page = node('/page.astro', { transformResult: { code: '' } });
		const component = node('/component.astro');
		page.importedModules.add(component);
		const { env, fetched } = fakeEnv([page, component]);

		await ensureModulesLoaded(env, page);

		assert.deepEqual(fetched, ['/component.astro']);
		assert.ok(component.transformResult);
	});

	it('fetches invalidated modules but leaves them without a transform, so module runners get fresh code', async () => {
		const page = node('/page.astro', { transformResult: { code: '' } });
		const runtime = node('/runtime.js', { lastHMRTimestamp: 1 });
		const store = node('\0astro:data-layer-content', { lastInvalidationTimestamp: 1 });
		page.importedModules.add(runtime);
		runtime.importedModules.add(store);
		const { env, fetched } = fakeEnv([page, runtime, store]);

		await ensureModulesLoaded(env, page);

		assert.deepEqual(fetched, ['/runtime.js', '\0astro:data-layer-content']);
		assert.equal(runtime.transformResult, null);
		assert.equal(store.transformResult, null);
	});
});
