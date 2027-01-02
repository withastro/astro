import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import v8 from 'node:v8';
import { type Fixture, loadFixture } from './test-utils.ts';

describe('experimental.incrementalBuild content module pruning', () => {
	const root = new URL('./fixtures/incremental-build-content-prune/', import.meta.url);
	const rootPath = fileURLToPath(root);
	const cacheDir = new URL('node_modules/.astro/', root);
	const pruneCacheFile = new URL('incremental-content-graph.v8', cacheDir);

	const alphaFile = new URL('src/content/docs/alpha.mdx', root);
	const betaFile = new URL('src/content/docs/beta.mdx', root);
	const deltaFile = new URL('src/content/docs/delta.mdx', root);
	const gammaFile = new URL('src/content/docs/gamma.mdx', root);
	const zetaFile = new URL('src/content/docs/zeta.mdx', root);
	const partialFile = new URL('src/content/partials/shared-note.mdx', root);
	const calloutFile = new URL('src/components/Callout.astro', root);

	const originals = new Map<URL, string>();
	let transformedMdx: string[] = [];
	let fixture: Fixture;

	function resetTransformSpy() {
		transformedMdx = [];
	}

	function uniqueTransformedMdx(): string[] {
		return [...new Set(transformedMdx)].sort();
	}

	function readPruneCache() {
		return v8.deserialize(fs.readFileSync(pruneCacheFile));
	}

	before(async () => {
		for (const file of [
			alphaFile,
			betaFile,
			deltaFile,
			gammaFile,
			zetaFile,
			partialFile,
			calloutFile,
		]) {
			originals.set(file, fs.readFileSync(file, 'utf-8'));
		}
		fs.rmSync(new URL('dist/', root), { recursive: true, force: true });
		fs.rmSync(cacheDir, { recursive: true, force: true });
		fs.rmSync(new URL('.astro/', root), { recursive: true, force: true });

		fixture = await loadFixture({
			root,
			build: {
				inlineStylesheets: 'never',
			},
			experimental: {
				incrementalBuild: true,
			},
			vite: {
				build: {
					assetsInlineLimit: 0,
				},
				plugins: [
					{
						name: 'test:mdx-transform-spy',
						transform: {
							filter: { id: /\.mdx$/ },
							handler(_code, id) {
								const clean = id.split('?')[0].replace(/\\/g, '/');
								const normalizedRoot = rootPath.replace(/\\/g, '/');
								const rel = clean.startsWith(normalizedRoot)
									? clean.slice(normalizedRoot.length)
									: clean;
								transformedMdx.push(rel);
							},
						},
					},
				],
			},
		});

		resetTransformSpy();
		await fixture.build();
	});

	after(() => {
		for (const [file, content] of originals) {
			fs.writeFileSync(file, content);
		}
	});

	it('cold build compiles all MDX entries and writes the sibling v8 prune cache', async () => {
		assert.equal(uniqueTransformedMdx().length, 13);

		const cache = readPruneCache();
		assert.ok(cache.entries['src/content/docs/alpha.mdx']);
		assert.ok(cache.entries['src/content/docs/beta.mdx']);
		assert.ok(cache.entries['src/content/docs/gamma.mdx']);
		assert.ok(cache.entries['src/content/partials/shared-note.mdx']);
		assert.ok(
			cache.pinnedEntries.includes('src/content/partials/unkeyed-home.mdx'),
			'unkeyed route content entry should be pinned',
		);
		assert.deepEqual([...cache.anchorEntries].sort(), [
			'src/content/docs/alpha.mdx',
			'src/content/docs/delta.mdx',
			'src/content/docs/epsilon.mdx',
		]);

		const alphaHtml = await fixture.readFile('/docs/alpha/index.html');
		assert.match(alphaHtml, /Alpha Body v1/);
		assert.match(alphaHtml, /Partial content v1/);
		assert.match(alphaHtml, /callout-v1/);
		assert.match(alphaHtml, /<link rel="stylesheet" href="(\/_astro\/[^"]+\.css)"/);
		assert.match(alphaHtml, /<img src="(\/_astro\/dot\.[^"]+\.png)"/);
		assert.match(alphaHtml, /<script type="module" src="(\/_astro\/[^"]+\.js)"/);
	});

	it('warm no-op rebuild keeps only anchors + pinned entries while restoring HTML, CSS, images, and scripts', async () => {
		const beforeAlpha = await fixture.readFile('/docs/alpha/index.html');
		const cssHref = /<link rel="stylesheet" href="(\/_astro\/[^"]+\.css)"/.exec(beforeAlpha)?.[1];
		const imgSrc = /<img src="(\/_astro\/dot\.[^"]+\.png)"/.exec(beforeAlpha)?.[1];
		const scriptSrc = /<script type="module" src="(\/_astro\/[^"]+\.js)"/.exec(beforeAlpha)?.[1];
		assert.ok(cssHref && imgSrc && scriptSrc);

		resetTransformSpy();
		await fixture.build();

		assert.deepEqual(uniqueTransformedMdx(), [
			'src/content/docs/alpha.mdx',
			'src/content/docs/delta.mdx',
			'src/content/docs/epsilon.mdx',
			'src/content/partials/shared-note.mdx',
			'src/content/partials/unkeyed-home.mdx',
		]);

		assert.equal(await fixture.readFile('/docs/alpha/index.html'), beforeAlpha);
		assert.equal(fixture.pathExists(cssHref), true, `propagated CSS ${cssHref} should exist`);
		assert.equal(fixture.pathExists(imgSrc), true, `untransformed image ${imgSrc} should exist`);
		assert.equal(fixture.pathExists(scriptSrc), true, `client script ${scriptSrc} should exist`);
		assert.match(await fixture.readFile('/index.html'), /Home intro v1/);
	});

	it('editing one non-anchor MDX body compiles only that entry plus anchors/pinned', async () => {
		fs.writeFileSync(betaFile, originals.get(betaFile)!.replace('Beta Body v1', 'Beta Body v2'));

		resetTransformSpy();
		await fixture.build();

		assert.deepEqual(uniqueTransformedMdx(), [
			'src/content/docs/alpha.mdx',
			'src/content/docs/beta.mdx',
			'src/content/docs/delta.mdx',
			'src/content/docs/epsilon.mdx',
			'src/content/partials/shared-note.mdx',
			'src/content/partials/unkeyed-home.mdx',
		]);

		assert.match(await fixture.readFile('/docs/beta/index.html'), /Beta Body v2/);
		assert.match(await fixture.readFile('/docs/alpha/index.html'), /Alpha Body v1/);
		assert.match(await fixture.readFile('/docs/gamma/index.html'), /Gamma Body v1/);
	});

	it('editing a partial keeps both the partial and pages that render it via co-rendering closure', async () => {
		fs.writeFileSync(
			partialFile,
			originals.get(partialFile)!.replace('Partial content v1', 'Partial content v2'),
		);

		resetTransformSpy();
		await fixture.build();

		const transformed = uniqueTransformedMdx();
		assert.ok(transformed.includes('src/content/docs/alpha.mdx'));
		assert.ok(transformed.includes('src/content/partials/shared-note.mdx'));
		assert.ok(!transformed.includes('src/content/docs/beta.mdx'));
		assert.ok(!transformed.includes('src/content/docs/gamma.mdx'));
		assert.ok(!transformed.includes('src/content/docs/zeta.mdx'));
		assert.match(await fixture.readFile('/docs/alpha/index.html'), /Partial content v2/);
	});

	it('falls back cleanly to a full build when a frontmatter edit invalidates a pruned sibling cacheKey', async () => {
		fs.writeFileSync(
			gammaFile,
			originals.get(gammaFile)!.replace('title: Gamma', 'title: Gamma v2'),
		);

		resetTransformSpy();
		await fixture.build();

		assert.equal(uniqueTransformedMdx().length, 13);
		assert.match(await fixture.readFile('/docs/gamma/index.html'), /<title>Gamma v2<\/title>/);
		assert.match(await fixture.readFile('/docs/beta/index.html'), /Gamma ref: Gamma v2/);
	});

	it('falls back cleanly to a full build when a shared component is edited', async () => {
		fs.writeFileSync(calloutFile, originals.get(calloutFile)!.replace('callout-v1', 'callout-v2'));

		resetTransformSpy();
		await fixture.build();

		assert.equal(uniqueTransformedMdx().length, 13);
		assert.match(await fixture.readFile('/docs/alpha/index.html'), /callout-v2/);
		assert.match(await fixture.readFile('/docs/beta/index.html'), /callout-v2/);
		assert.match(await fixture.readFile('/docs/gamma/index.html'), /Gamma Body v1/);
	});

	it('falls back cleanly to a full build when an anchor entry is edited', async () => {
		fs.writeFileSync(
			deltaFile,
			originals.get(deltaFile)!.replace('Delta Body v1', 'Delta Body v2'),
		);

		resetTransformSpy();
		await fixture.build();

		assert.equal(uniqueTransformedMdx().length, 13);
		assert.match(await fixture.readFile('/docs/delta/index.html'), /Delta Body v2/);
	});

	it('recovers cleanly when a cached output copy is missing on disk', async () => {
		const cachedZeta = new URL('dist/docs/zeta/index.html', cacheDir);
		assert.equal(fs.existsSync(cachedZeta), true);
		fs.rmSync(cachedZeta, { force: true });

		resetTransformSpy();
		await fixture.build();

		assert.equal(uniqueTransformedMdx().length, 13);
		assert.match(await fixture.readFile('/docs/zeta/index.html'), /Zeta Body v1/);
		assert.equal(fs.existsSync(cachedZeta), true);
	});

	it('drops deleted non-anchor entries from the prune cache and prunes their outputs', async () => {
		fs.rmSync(zetaFile, { force: true });

		resetTransformSpy();
		await fixture.build();

		const cache = readPruneCache();
		assert.equal(cache.entries['src/content/docs/zeta.mdx'], undefined);
		assert.equal(fixture.pathExists('/docs/zeta/index.html'), false);
		assert.ok(!uniqueTransformedMdx().includes('src/content/docs/eta.mdx'));
	});

	it('rebuilds all MDX entries when --force is passed', async () => {
		resetTransformSpy();
		await fixture.build({ force: true });

		assert.equal(uniqueTransformedMdx().length, 12);
	});
});

describe('experimental.incrementalBuild content module pruning with wrapped render errors and parallelPrerender', () => {
	const root = new URL('./fixtures/incremental-build-content-prune/', import.meta.url);
	const cacheDir = new URL('node_modules/.astro/', root);
	const slugPageFile = new URL('src/pages/docs/[slug].astro', root);
	let originalSlugPage: string;
	let fixture: Fixture;

	before(async () => {
		originalSlugPage = fs.readFileSync(slugPageFile, 'utf-8');
		fs.writeFileSync(
			slugPageFile,
			originalSlugPage.replace(
				'const { Content } = await render(entry);',
				`let rendered;
try {
	rendered = await render(entry);
} catch (cause) {
	throw new Error(\`failed to render \${entry.id}\`, { cause });
}
const { Content } = rendered;`,
			),
		);
		fs.rmSync(new URL('dist/', root), { recursive: true, force: true });
		fs.rmSync(cacheDir, { recursive: true, force: true });
		fs.rmSync(new URL('.astro/', root), { recursive: true, force: true });

		fixture = await loadFixture({
			root,
			build: {
				inlineStylesheets: 'never',
			},
			experimental: {
				incrementalBuild: true,
				parallelPrerender: { workers: 2 },
			},
		});

		await fixture.build();
	});

	after(() => {
		fs.writeFileSync(slugPageFile, originalSlugPage);
	});

	it('falls back cleanly when a pruned entry error is wrapped in Error.cause', async () => {
		const cachedZeta = new URL('dist/docs/zeta/index.html', cacheDir);
		assert.equal(fs.existsSync(cachedZeta), true);
		fs.rmSync(cachedZeta, { force: true });

		await fixture.build();

		assert.match(await fixture.readFile('/docs/zeta/index.html'), /Zeta Body v1/);
		assert.equal(fs.existsSync(cachedZeta), true);
	});
});

describe('experimental.incrementalBuild retry with the entries stale pages need', () => {
	const root = new URL('./fixtures/incremental-build-content-prune/', import.meta.url);
	const rootPath = fileURLToPath(root).replace(/\\/g, '/');
	const cacheDir = new URL('node_modules/.astro/', root);
	const docsDir = new URL('src/content/docs/', root);
	const gammaFile = new URL('gamma.mdx', docsDir);
	// Enough entries that the ones a retry adds stay under the full-build ratio.
	const extraFiles = Array.from({ length: 12 }, (_, i) => new URL(`extra-${i}.mdx`, docsDir));
	const originals = new Map<URL, string>();
	let bundles: string[][] = [];
	let fixture: Fixture;

	async function build(): Promise<string[][]> {
		bundles = [];
		await fixture.build();
		return bundles.map((bundle) => [...new Set(bundle)].sort());
	}

	before(async () => {
		for (const file of [gammaFile]) {
			originals.set(file, fs.readFileSync(file, 'utf-8'));
		}
		for (const [i, file] of extraFiles.entries()) {
			fs.writeFileSync(file, `---\ntitle: Extra ${i}\n---\n\nExtra body ${i}\n`);
		}
		for (const dir of [new URL('dist/', root), cacheDir, new URL('.astro/', root)]) {
			fs.rmSync(dir, { recursive: true, force: true });
		}
		fixture = await loadFixture({
			root,
			experimental: { incrementalBuild: true },
			vite: {
				plugins: [
					{
						name: 'test:mdx-bundle-spy',
						applyToEnvironment: (environment) => environment.name === 'prerender',
						buildStart() {
							bundles.push([]);
						},
						transform: {
							filter: { id: /\.mdx$/ },
							handler(_code, id) {
								const file = id.split('?')[0].replace(/\\/g, '/');
								bundles.at(-1)!.push(file.replace(`${rootPath}src/content/`, ''));
							},
						},
					},
				],
			},
		});
		await fixture.build();
	});

	after(() => {
		for (const [file, content] of originals) fs.writeFileSync(file, content);
		for (const file of extraFiles) fs.rmSync(file, { force: true });
	});

	it('adds only the entries of pages whose cacheKey changed', async () => {
		fs.writeFileSync(
			gammaFile,
			originals.get(gammaFile)!.replace('title: Gamma', 'title: Gamma v2'),
		);

		const [first, retry, ...rest] = await build();

		assert.deepEqual(rest, []);
		assert.ok(first.includes('docs/gamma.mdx'));
		assert.ok(!first.includes('docs/beta.mdx'));
		assert.deepEqual(retry, [...first, 'docs/beta.mdx'].sort());
		assert.match(await fixture.readFile('/docs/beta/index.html'), /Gamma ref: Gamma v2/);
		assert.match(await fixture.readFile('/docs/beta/index.html'), /Beta Body v1/);
		assert.match(await fixture.readFile('/docs/zeta/index.html'), /Zeta Body v1/);
	});

	it('leaves a cache the next build can reuse', async () => {
		const [first, ...rest] = await build();

		assert.deepEqual(rest, []);
		assert.ok(!first.includes('docs/beta.mdx'));
		assert.ok(!first.includes('docs/gamma.mdx'));
		assert.match(await fixture.readFile('/docs/beta/index.html'), /Gamma ref: Gamma v2/);
	});

	it('bundles everything when the retry still misses an entry', async () => {
		fs.writeFileSync(
			gammaFile,
			originals.get(gammaFile)!.replace('title: Gamma', 'title: Gamma v3'),
		);
		fs.rmSync(new URL('dist/docs/zeta/index.html', cacheDir));

		const built = await build();

		assert.equal(built.length, 3);
		assert.equal(built[2].length, 25);
		assert.match(await fixture.readFile('/docs/beta/index.html'), /Gamma ref: Gamma v3/);
		assert.match(await fixture.readFile('/docs/zeta/index.html'), /Zeta Body v1/);
	});
});
