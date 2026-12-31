import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { type Fixture, loadFixture } from './test-utils.ts';

describe('experimental.incrementalBuild static routes and endpoints', () => {
	const root = new URL('./fixtures/incremental-build-static-routes/', import.meta.url);
	const cacheDir = new URL('node_modules/.astro/', root);
	const cacheFile = new URL('incremental-build.json', cacheDir);
	const feedDataFile = new URL('src/data/feed.ts', root);
	let originalFeedData: string;
	let fixture: Fixture;

	before(async () => {
		originalFeedData = fs.readFileSync(feedDataFile, 'utf-8');
		fs.rmSync(new URL('dist/', root), { recursive: true, force: true });
		fs.rmSync(cacheDir, { recursive: true, force: true });
		fixture = await loadFixture({
			root,
			experimental: {
				incrementalBuild: true,
			},
		});
		await fixture.build();
	});

	after(() => {
		fs.writeFileSync(feedDataFile, originalFeedData);
	});

	it('records static endpoints and pages exporting getCacheKey()', async () => {
		const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
		assert.equal(cache.routes['src/pages/feed.xml.ts']?.paths['/feed.xml']?.cacheKey, 'v1');
		assert.equal(cache.routes['src/pages/about.astro']?.paths['/about']?.cacheKey, 'about-v1');
		assert.equal(cache.routes['src/pages/opt-out.json.ts'], undefined);
		assert.equal(cache.routes['src/pages/index.astro'], undefined);

		assert.equal(await fixture.readFile('/feed.xml'), '<rss><title>Feed Title v1</title></rss>');
		assert.match(await fixture.readFile('/about/index.html'), /About: Feed Title v1/);
	});

	it('skips and restores unchanged static endpoints and pages on rebuild', async () => {
		const cachedFeed = new URL('dist/feed.xml', cacheDir);
		const cachedAbout = new URL('dist/about/index.html', cacheDir);
		fs.writeFileSync(cachedFeed, '<rss>sentinel-feed</rss>');
		fs.writeFileSync(cachedAbout, 'sentinel-about');

		await fixture.build();

		assert.equal(await fixture.readFile('/feed.xml'), '<rss>sentinel-feed</rss>');
		assert.equal(await fixture.readFile('/about/index.html'), 'sentinel-about');
	});

	it('re-renders static endpoints and pages when their dependency changes', async () => {
		// Change FEED_TITLE without changing FEED_VERSION (cacheKey stays identical,
		// so invalidation must come from the route dependency hash).
		fs.writeFileSync(
			feedDataFile,
			`export const FEED_VERSION = 'v1';\nexport const FEED_TITLE = 'Feed Title v2';\n`,
		);

		await fixture.build();

		assert.equal(await fixture.readFile('/feed.xml'), '<rss><title>Feed Title v2</title></rss>');
		assert.match(await fixture.readFile('/about/index.html'), /About: Feed Title v2/);
	});

	it('re-renders static endpoints and pages when getCacheKey() returns a new value', async () => {
		fs.writeFileSync(
			feedDataFile,
			`export const FEED_VERSION = 'v2';\nexport const FEED_TITLE = 'Feed Title v2';\n`,
		);

		await fixture.build();

		const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
		assert.equal(cache.routes['src/pages/feed.xml.ts']?.paths['/feed.xml']?.cacheKey, 'v2');
		assert.equal(cache.routes['src/pages/about.astro']?.paths['/about']?.cacheKey, 'about-v2');
	});

	it('restores static endpoints and pages under experimental.parallelPrerender', async () => {
		const parallelCacheDir = new URL('node_modules/.astro-parallel/', root);
		const parallelFixture = await loadFixture({
			root,
			outDir: './dist-parallel/',
			cacheDir: './node_modules/.astro-parallel/',
			experimental: {
				incrementalBuild: true,
				parallelPrerender: { workers: 2 },
			},
		});
		fs.rmSync(new URL('dist-parallel/', root), { recursive: true, force: true });
		fs.rmSync(parallelCacheDir, { recursive: true, force: true });

		await parallelFixture.build();

		fs.writeFileSync(new URL('dist/feed.xml', parallelCacheDir), '<rss>parallel-sentinel</rss>');
		fs.writeFileSync(new URL('dist/about/index.html', parallelCacheDir), 'parallel-about-sentinel');

		await parallelFixture.build();

		assert.equal(await parallelFixture.readFile('/feed.xml'), '<rss>parallel-sentinel</rss>');
		assert.equal(await parallelFixture.readFile('/about/index.html'), 'parallel-about-sentinel');

		fs.rmSync(new URL('dist-parallel/', root), { recursive: true, force: true });
		fs.rmSync(parallelCacheDir, { recursive: true, force: true });
	});
});
