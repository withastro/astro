import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { IncrementalManifest } from '../../../dist/core/build/incremental.js';
import {
	computeContentPruneKeepSet,
	expandContentPrunePlan,
	type ContentPruneCache,
	type ContentPrunePlan,
	findPrunedContentEntryError,
	generatePrunedContentModulesCode,
	parseContentModulesMap,
	PRUNED_CONTENT_ERROR_CODE,
	readContentPruneCache,
	selectAnchorEntries,
	writeContentPruneCache,
} from '../../../dist/core/build/incremental-content-prune.js';

function makeManifest(routes: Record<string, Record<string, string[]>> = {}): IncrementalManifest {
	const out: IncrementalManifest = {
		version: 1,
		configHash: 'cfg',
		lockfileHash: 'lock',
		keyDigest: 'key',
		routes: {},
	};
	for (const [routeComp, paths] of Object.entries(routes)) {
		out.routes[routeComp] = { dependencyHash: 'dep', paths: {} };
		for (const [pathname, contentKeys] of Object.entries(paths)) {
			const contentHashes: Record<string, string> = {};
			for (const k of contentKeys) contentHashes[k] = `h:${k}`;
			out.routes[routeComp].paths[pathname] = {
				cacheKey: pathname,
				outputFile: `${pathname}/index.html`,
				contentHashes,
			};
		}
	}
	return out;
}

const TEST_ROOT_FS = path.resolve('/project');
const TEST_ROOT_POSIX = TEST_ROOT_FS.replaceAll('\\', '/');

function makeCache(overrides: Partial<ContentPruneCache> = {}): ContentPruneCache {
	return {
		version: 1,
		configHash: 'cfg',
		lockfileHash: 'lock',
		sharedFiles: {
			[`${TEST_ROOT_POSIX}/src/pages/[slug].astro`]: 'sha-page',
			[`${TEST_ROOT_POSIX}/src/components/Callout.astro`]: 'sha-callout',
		},
		entries: {
			'src/content/docs/a.mdx': { sourceHash: 'sha-a', renderHash: 'r-a' },
			'src/content/docs/b.mdx': { sourceHash: 'sha-b', renderHash: 'r-b' },
			'src/content/docs/c.mdx': { sourceHash: 'sha-c', renderHash: 'r-c' },
			'src/content/docs/d.mdx': { sourceHash: 'sha-d', renderHash: 'r-d' },
			'src/content/docs/e.mdx': { sourceHash: 'sha-e', renderHash: 'r-e' },
			'src/content/partials/p.mdx': { sourceHash: 'sha-p', renderHash: 'r-p' },
		},
		anchorEntries: ['src/content/docs/a.mdx'],
		anchorFeatures: ['css:/project/src/components/Callout.astro?astro&type=style'],
		pinnedEntries: [],
		prerenderCssChunks: [],
		...overrides,
	};
}

function makeHashFn(hashes: Record<string, string>) {
	return async (filePath: string) => hashes[filePath.replaceAll('\\', '/')] ?? null;
}

describe('incremental-content-prune', () => {
	describe('parseContentModulesMap & generatePrunedContentModulesCode', () => {
		it('parses double and single quoted dynamic import entries', () => {
			const source = [
				'export default new Map([',
				'  ["src/content/docs/a.mdx", () => import("/abs/a.mdx?astroPropagatedAssets")],',
				"  ['src/content/docs/b.mdx', () => import('/abs/b.mdx?astroPropagatedAssets')],",
				']);',
			].join('\n');
			const map = parseContentModulesMap(source);
			assert.ok(map);
			assert.equal(map.get('src/content/docs/a.mdx'), '/abs/a.mdx?astroPropagatedAssets');
			assert.equal(map.get('src/content/docs/b.mdx'), '/abs/b.mdx?astroPropagatedAssets');
		});

		it('generates real imports for kept entries and structured error stubs for pruned entries', () => {
			const plan: ContentPrunePlan = {
				contentModulesId: '/project/.astro/content-modules.mjs',
				currentEntries: new Map([
					['src/content/docs/a.mdx', '/abs/a.mdx?astroPropagatedAssets'],
					['src/content/docs/b.mdx', '/abs/b.mdx?astroPropagatedAssets'],
				]),
				keepEntries: new Set(['src/content/docs/a.mdx']),
				prunedEntries: new Set(['src/content/docs/b.mdx']),
				previousCache: makeCache(),
			};
			const code = generatePrunedContentModulesCode(plan);
			assert.ok(code.includes('() => import("/abs/a.mdx?astroPropagatedAssets")'));
			assert.ok(!code.includes('import("/abs/b.mdx'));
			assert.ok(code.includes(PRUNED_CONTENT_ERROR_CODE));
			assert.ok(code.includes('__astroPruned("src/content/docs/b.mdx")'));
		});
	});

	describe('v8 cache persistence', () => {
		it('roundtrips ContentPruneCache and rejects hash/version mismatch or corrupted files', () => {
			const dir = fs.mkdtempSync(path.join(tmpdir(), 'astro-prune-v8-'));
			try {
				const settings = {
					config: { cacheDir: pathToFileURL(dir + path.sep) },
				} as any;
				const cache = makeCache();
				writeContentPruneCache(settings, cache);

				assert.deepEqual(readContentPruneCache(settings, 'cfg', 'lock'), cache);
				assert.equal(readContentPruneCache(settings, 'cfg-other', 'lock'), null);
				assert.equal(readContentPruneCache(settings, 'cfg', 'lock-other'), null);

				writeContentPruneCache(settings, { ...cache, version: 999 });
				assert.equal(readContentPruneCache(settings, 'cfg', 'lock'), null);

				fs.writeFileSync(path.join(dir, 'incremental-content-graph.v8'), 'not-valid-v8');
				assert.equal(readContentPruneCache(settings, 'cfg', 'lock'), null);
			} finally {
				fs.rmSync(dir, { recursive: true, force: true });
			}
		});
	});

	describe('selectAnchorEntries', () => {
		it('picks a deterministic cover across entries', () => {
			const cover = selectAnchorEntries(
				new Map([
					['docs/z.mdx', ['f1', 'f2']],
					['docs/a.mdx', ['f1', 'f2']],
					['docs/b.mdx', ['f2', 'f3']],
					['docs/c.mdx', ['f3']],
					['docs/plain.mdx', []],
				]),
			);
			// docs/a.mdx ties with docs/z.mdx on feature count 2 and wins alphabetically; docs/b.mdx covers f3.
			assert.deepEqual(cover.anchorEntries, ['docs/a.mdx', 'docs/b.mdx']);
			assert.deepEqual(cover.anchorFeatures, ['f1', 'f2', 'f3']);
		});
	});

	describe('computeContentPruneKeepSet', () => {
		const rootFsPath = TEST_ROOT_FS;
		const currentEntries = new Map([
			['src/content/docs/a.mdx', `${TEST_ROOT_POSIX}/src/content/docs/a.mdx`],
			['src/content/docs/b.mdx', `${TEST_ROOT_POSIX}/src/content/docs/b.mdx`],
			['src/content/docs/c.mdx', `${TEST_ROOT_POSIX}/src/content/docs/c.mdx`],
			['src/content/docs/d.mdx', `${TEST_ROOT_POSIX}/src/content/docs/d.mdx`],
			['src/content/docs/e.mdx', `${TEST_ROOT_POSIX}/src/content/docs/e.mdx`],
			['src/content/partials/p.mdx', `${TEST_ROOT_POSIX}/src/content/partials/p.mdx`],
		]);
		const baseHashes: Record<string, string> = {
			[`${TEST_ROOT_POSIX}/src/pages/[slug].astro`]: 'sha-page',
			[`${TEST_ROOT_POSIX}/src/components/Callout.astro`]: 'sha-callout',
			[`${TEST_ROOT_POSIX}/src/content/docs/a.mdx`]: 'sha-a',
			[`${TEST_ROOT_POSIX}/src/content/docs/b.mdx`]: 'sha-b',
			[`${TEST_ROOT_POSIX}/src/content/docs/c.mdx`]: 'sha-c',
			[`${TEST_ROOT_POSIX}/src/content/docs/d.mdx`]: 'sha-d',
			[`${TEST_ROOT_POSIX}/src/content/docs/e.mdx`]: 'sha-e',
			[`${TEST_ROOT_POSIX}/src/content/partials/p.mdx`]: 'sha-p',
		};

		it('keeps only anchor and pinned entries on a warm no-op', async () => {
			const res = await computeContentPruneKeepSet({
				previousCache: makeCache({ pinnedEntries: ['src/content/docs/e.mdx'] }),
				previousManifest: makeManifest(),
				currentEntries,
				rootFsPath,
				hashFile: makeHashFn(baseHashes),
			});
			assert.ok(res);
			assert.deepEqual([...res.keepEntries].sort(), [
				'src/content/docs/a.mdx',
				'src/content/docs/e.mdx',
			]);
			assert.equal(res.prunedEntries.size, 4);
		});

		it('falls back to full build when any shared non-content file changes or disappears', async () => {
			const changed = await computeContentPruneKeepSet({
				previousCache: makeCache(),
				previousManifest: makeManifest(),
				currentEntries,
				rootFsPath,
				hashFile: makeHashFn({
					...baseHashes,
					[`${TEST_ROOT_POSIX}/src/components/Callout.astro`]: 'sha-callout-v2',
				}),
			});
			assert.equal(changed, null);

			const missingHashes = { ...baseHashes };
			delete missingHashes[`${TEST_ROOT_POSIX}/src/pages/[slug].astro`];
			const missing = await computeContentPruneKeepSet({
				previousCache: makeCache(),
				previousManifest: makeManifest(),
				currentEntries,
				rootFsPath,
				hashFile: makeHashFn(missingHashes),
			});
			assert.equal(missing, null);
		});

		it('falls back to full build when an anchor entry is edited or deleted', async () => {
			const editedAnchor = await computeContentPruneKeepSet({
				previousCache: makeCache(),
				previousManifest: makeManifest(),
				currentEntries,
				rootFsPath,
				hashFile: makeHashFn({
					...baseHashes,
					[`${TEST_ROOT_POSIX}/src/content/docs/a.mdx`]: 'sha-a-v2',
				}),
			});
			assert.equal(editedAnchor, null);

			const withoutAnchor = new Map(currentEntries);
			withoutAnchor.delete('src/content/docs/a.mdx');
			const deletedAnchor = await computeContentPruneKeepSet({
				previousCache: makeCache(),
				previousManifest: makeManifest(),
				currentEntries: withoutAnchor,
				rootFsPath,
				hashFile: makeHashFn(baseHashes),
			});
			assert.equal(deletedAnchor, null);
		});

		it('expands co-rendered siblings when a shared partial changes', async () => {
			const manifest = makeManifest({
				'src/pages/[slug].astro': {
					'/docs/b': ['src/content/docs/b.mdx', 'src/content/partials/p.mdx'],
				},
			});
			// 7 entries so keeping a (anchor) + p (changed) + b (co-rendered) = 3/7 < 50%.
			const sevenEntries = new Map([
				...currentEntries,
				['src/content/docs/f.mdx', `${TEST_ROOT_POSIX}/src/content/docs/f.mdx`],
			]);
			const cache = makeCache();
			cache.entries['src/content/docs/f.mdx'] = { sourceHash: 'sha-f', renderHash: 'r-f' };

			const res = await computeContentPruneKeepSet({
				previousCache: cache,
				previousManifest: manifest,
				currentEntries: sevenEntries,
				rootFsPath,
				hashFile: makeHashFn({
					...baseHashes,
					[`${TEST_ROOT_POSIX}/src/content/docs/f.mdx`]: 'sha-f',
					[`${TEST_ROOT_POSIX}/src/content/partials/p.mdx`]: 'sha-p-v2',
				}),
			});
			assert.ok(res);
			assert.deepEqual([...res.keepEntries].sort(), [
				'src/content/docs/a.mdx',
				'src/content/docs/b.mdx',
				'src/content/partials/p.mdx',
			]);
		});

		it('falls back to full build when keep ratio reaches 50%', async () => {
			const res = await computeContentPruneKeepSet({
				previousCache: makeCache(),
				previousManifest: makeManifest(),
				currentEntries,
				rootFsPath,
				hashFile: makeHashFn({
					...baseHashes,
					[`${TEST_ROOT_POSIX}/src/content/docs/b.mdx`]: 'sha-b-v2',
					[`${TEST_ROOT_POSIX}/src/content/docs/c.mdx`]: 'sha-c-v2',
				}),
			});
			// a (anchor) + b + c = 3 / 6 = 50% -> fallback.
			assert.equal(res, null);
		});
	});

	describe('findPrunedContentEntryError', () => {
		function makePrunedError(entryPath: string) {
			return Object.assign(new Error(`Pruned content entry: ${entryPath}`), {
				code: PRUNED_CONTENT_ERROR_CODE,
				entryPath,
			});
		}

		it('matches a direct pruned content entry error', () => {
			const err = makePrunedError('src/content/docs/a.mdx');
			assert.equal(findPrunedContentEntryError(err), err);
		});

		it('unwraps a pruned content entry error nested in Error.cause', () => {
			const pruned = makePrunedError('src/content/docs/a.mdx');
			const wrapped = new Error('failed to render prose entry', { cause: pruned });
			const doublyWrapped = new Error('page render failed', { cause: wrapped });
			assert.equal(findPrunedContentEntryError(wrapped), pruned);
			assert.equal(findPrunedContentEntryError(doublyWrapped), pruned);
		});

		it('returns null for unrelated errors, primitives, and cyclic cause chains', () => {
			assert.equal(findPrunedContentEntryError(null), null);
			assert.equal(findPrunedContentEntryError('boom'), null);
			assert.equal(findPrunedContentEntryError(new Error('ordinary')), null);

			const a: Error & { cause?: unknown } = new Error('a');
			const b: Error & { cause?: unknown } = new Error('b', { cause: a });
			a.cause = b;
			assert.equal(findPrunedContentEntryError(a), null);
		});
	});
});

describe('expandContentPrunePlan', () => {
	const plan = (total: number, kept: number): ContentPrunePlan => {
		const keys = Array.from({ length: total }, (_, i) => `docs/${i}.mdx`);
		return {
			contentModulesId: 'content-modules.mjs',
			currentEntries: new Map(keys.map((k) => [k, k])),
			keepEntries: new Set(keys.slice(0, kept)),
			prunedEntries: new Set(keys.slice(kept)),
			previousCache: makeCache(),
		};
	};

	it('moves the needed entries from pruned to kept', () => {
		const expanded = expandContentPrunePlan(plan(10, 1), new Set(['docs/5.mdx']));
		assert.deepEqual([...expanded!.keepEntries], ['docs/0.mdx', 'docs/5.mdx']);
		assert.equal(expanded!.prunedEntries.size, 8);
		assert.ok(!expanded!.prunedEntries.has('docs/5.mdx'));
	});

	it('returns null when half of the entries would be bundled', () => {
		const needed = new Set(['docs/1.mdx', 'docs/2.mdx', 'docs/3.mdx', 'docs/4.mdx']);
		assert.equal(expandContentPrunePlan(plan(10, 1), needed), null);
	});
});
