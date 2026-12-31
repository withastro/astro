import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { type Fixture, loadFixture } from './test-utils.ts';

/**
 * A restored page embeds outputs of the bundle (content-hashed chunk and
 * stylesheet names), which can change without any change to the page's own
 * module graph. Each case edits only the home page or a module it shares, then
 * checks that the cached pages do not link files the new build did not emit.
 */
describe('experimental.incrementalBuild bundle outputs embedded in restored pages', () => {
	const root = new URL('./fixtures/incremental-build-bundle-outputs/', import.meta.url);
	const dist = new URL('dist/', root);
	const CACHED_PAGES = ['docs/alpha/index.html', 'content/one/index.html'];
	const originals = new Map<string, string>();
	let fixture: Fixture;

	function read(file: string): string {
		return fs.readFileSync(new URL(file, root), 'utf-8');
	}

	function write(file: string, content: string): void {
		if (!originals.has(file)) originals.set(file, read(file));
		fs.writeFileSync(new URL(file, root), content);
	}

	function restoreSources(): void {
		for (const [file, content] of originals) fs.writeFileSync(new URL(file, root), content);
	}

	/** `/_astro/` URLs referenced from every built HTML page that are missing from `dist/`. */
	function missingAssets(): string[] {
		const missing: string[] = [];
		for (const file of fs.readdirSync(dist, { recursive: true })) {
			if (!file.toString().endsWith('.html')) continue;
			const html = fs.readFileSync(new URL(file.toString(), dist), 'utf-8');
			for (const [url] of html.matchAll(/\/_astro\/[^"'\s)]+/g)) {
				if (!fs.existsSync(new URL(`.${url}`, dist))) missing.push(`${file}: ${url}`);
			}
		}
		return missing;
	}

	/** Build the original sources with an empty incremental cache. */
	async function buildFromScratch(): Promise<void> {
		restoreSources();
		fs.rmSync(dist, { recursive: true, force: true });
		fs.rmSync(new URL('node_modules/.astro/', root), { recursive: true, force: true });
		await fixture.build();
	}

	async function editAndRebuild(edit: () => void): Promise<string[]> {
		await buildFromScratch();
		edit();
		await fixture.build();
		return missingAssets();
	}

	before(async () => {
		fixture = await loadFixture({ root, experimental: { incrementalBuild: true } });
	});

	after(() => {
		restoreSources();
	});

	it('does not restore pages linking a stylesheet a plugin generates after transform', async () => {
		const missing = await editAndRebuild(() =>
			write(
				'src/pages/index.astro',
				read('src/pages/index.astro').replace('late-red', 'late-red late-blue'),
			),
		);
		assert.deepEqual(missing, []);
	});

	it('does not restore pages whose script chunk is regrouped by another page', async () => {
		// For this edit, a second build in the same process renders the previous
		// build's script URLs even on re-rendered pages (separate `astro build`
		// processes render the new ones), so check that the page is re-rendered
		// instead of checking its links.
		await buildFromScratch();
		fs.writeFileSync(
			new URL(`node_modules/.astro/dist/${CACHED_PAGES[0]}`, root),
			'cached sentinel',
		);
		write(
			'src/pages/index.astro',
			read('src/pages/index.astro').replace(
				"import { a } from '../lib/a';",
				"import { a } from '../lib/a';\n\timport { b } from '../lib/b';\n\tconsole.log(b());",
			),
		);
		await fixture.build();
		assert.notEqual(fs.readFileSync(new URL(CACHED_PAGES[0], dist), 'utf-8'), 'cached sentinel');
	});

	it('does not restore pages whose island chunk is regrouped by another island', async () => {
		const missing = await editAndRebuild(() =>
			write(
				'src/components/GuideIsland.jsx',
				"import { format } from '../lib/format.js';\n\nexport default function GuideIsland() {\n\treturn <p>{format('guide')}</p>;\n}\n",
			),
		);
		assert.deepEqual(missing, []);
	});

	it('does not restore pages whose content entry stylesheet is regrouped by another page', async () => {
		const missing = await editAndRebuild(() =>
			write(
				'src/pages/index.astro',
				read('src/pages/index.astro')
					.replace(
						"import Layout from '../layouts/Layout.astro';",
						"import Layout from '../layouts/Layout.astro';\nimport Note from '../components/Note.astro';",
					)
					.replace('<p class="late-red">home</p>', '<p class="late-red">home</p>\n\t<Note />'),
			),
		);
		assert.deepEqual(missing, []);
	});

	it('does not restore pages linking a stale injected page script', async () => {
		const missing = await editAndRebuild(() =>
			write('src/scripts/global.ts', "console.log('global v2');\n"),
		);
		assert.deepEqual(missing, []);
	});

	it('does not restore island pages linking a stale before-hydration script', async () => {
		// Same in-process limitation as the regrouped script case above.
		await buildFromScratch();
		fs.writeFileSync(
			new URL(`node_modules/.astro/dist/${CACHED_PAGES[0]}`, root),
			'cached sentinel',
		);
		write('src/scripts/hydrate.ts', "console.log('hydrate v2');\n");
		await fixture.build();
		assert.notEqual(fs.readFileSync(new URL(CACHED_PAGES[0], dist), 'utf-8'), 'cached sentinel');
	});

	it('restores every cacheable page when nothing changed', async () => {
		await buildFromScratch();
		// Astro empties the output dir each build, so a skipped page is restored
		// from its cached copy. A sentinel in the copy survives only a restore.
		for (const page of CACHED_PAGES) {
			fs.writeFileSync(new URL(`node_modules/.astro/dist/${page}`, root), 'cached sentinel');
		}
		await fixture.build();
		for (const page of CACHED_PAGES) {
			assert.equal(fs.readFileSync(new URL(page, dist), 'utf-8'), 'cached sentinel', page);
		}
	});
});
