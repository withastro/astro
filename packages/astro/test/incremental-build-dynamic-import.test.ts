import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, describe, it } from 'node:test';
import type { AstroInlineConfig, IncrementalBuildModuleMeta } from '../dist/types/public/index.js';
import { loadFixture } from './test-utils.ts';

describe('experimental.incrementalBuild dynamic imports', () => {
	const root = new URL('./fixtures/incremental-build-dynamic-import/', import.meta.url);
	const cacheFile = new URL('node_modules/.astro/incremental-build.json', root);
	const depFile = new URL('src/lib/dep.js', root);
	const ROUTE = 'src/pages/[slug].astro';

	function routeHash(): string | undefined {
		const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
		return cache.routes[ROUTE]?.dependencyHash;
	}

	async function build(vite?: AstroInlineConfig['vite']): Promise<void> {
		const fixture = await loadFixture({
			root,
			experimental: { incrementalBuild: true },
			vite,
		});
		await fixture.build();
	}

	let hashBefore: string | undefined;
	let hashAfter: string | undefined;

	before(async () => {
		fs.rmSync(new URL('dist/', root), { recursive: true, force: true });
		fs.rmSync(new URL('node_modules/.astro/', root), { recursive: true, force: true });
		fs.writeFileSync(depFile, "export const label = 'v1';\n");

		await build();
		hashBefore = routeHash();

		// Change a module the page reaches only through `await import(...)`.
		fs.writeFileSync(depFile, "export const label = 'v2';\n");
		await build();
		hashAfter = routeHash();

		fs.writeFileSync(depFile, "export const label = 'v1';\n");
	});

	it('records a dependency hash for a route with a dynamic import', () => {
		assert.ok(hashBefore, 'route should be tracked in the cache');
	});

	it('changes the route dependency hash when a dynamically imported dependency changes', () => {
		assert.notEqual(hashBefore, hashAfter);
	});

	it('ignores a dependency that a plugin marks as content data', async () => {
		const meta: IncrementalBuildModuleMeta = { astroIncremental: { kind: 'content-data' } };
		const vite = {
			plugins: [
				{
					name: 'test:content-data',
					transform: { filter: { id: /\/src\/lib\/dep\.js$/ }, handler: () => ({ meta }) },
				},
			],
		};
		try {
			await build(vite);
			const marked = routeHash();
			assert.ok(marked);
			assert.notEqual(marked, hashBefore);

			fs.writeFileSync(depFile, "export const label = 'v2';\n");
			await build(vite);
			assert.equal(routeHash(), marked);
		} finally {
			fs.writeFileSync(depFile, "export const label = 'v1';\n");
		}
	});
});
