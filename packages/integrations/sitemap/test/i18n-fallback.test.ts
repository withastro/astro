import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { type Fixture, loadFixture, readXML } from './test-utils.ts';

describe('i18n fallback', () => {
	let fixture: Fixture;
	let urls: string[];

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/i18n-fallback/',
		});
		await fixture.build();
		const data = await readXML(fixture.readFile('/sitemap-0.xml'));
		urls = data.urlset.url.map((url: { loc: string[] }) => url.loc[0]);
	});

	it('includes default locale pages', async () => {
		assert.equal(urls.includes('http://example.com/'), true);
		assert.equal(urls.includes('http://example.com/about/'), true);
	});

	it('includes fallback locale pages', async () => {
		assert.equal(urls.includes('http://example.com/fr/'), true);
		assert.equal(urls.includes('http://example.com/fr/about/'), true);
	});

	it('includes fallback locale pages of dynamic routes', async () => {
		assert.equal(urls.includes('http://example.com/blog/one/'), true);
		assert.equal(urls.includes('http://example.com/fr/blog/one/'), true);
		assert.equal(urls.includes('http://example.com/fr/blog/two/'), true);
		assert.equal(urls.includes('http://example.com/fr/blog/reindex/'), true);
		assert.equal(urls.includes('http://example.com/fr/blog/index/'), true);
	});

	it('excludes fallback URLs derived from pages built by other routes', async () => {
		assert.equal(urls.includes('http://example.com/fr/contact/'), true);
		assert.equal(urls.includes('http://example.com/fr/fr/'), false);
		assert.equal(urls.includes('http://example.com/fr/blog/'), false);
	});
});

for (const format of ['file', 'preserve'] as const) {
	it(`preserves dynamic slugs ending in index in fallback URLs with build.format: ${format}`, async () => {
		const fixture = await loadFixture({
			root: './fixtures/i18n-fallback/',
			outDir: `./dist/${format}/`,
			build: { format },
		});
		await fixture.build();
		const data = await readXML(fixture.readFile('/sitemap-0.xml'));
		const urls = data.urlset.url.map((url: { loc: string[] }) => url.loc[0]);
		assert.ok(urls.includes('http://example.com/fr/blog/reindex'));
		assert.ok(urls.includes('http://example.com/fr/blog/index'));
		assert.ok(!urls.includes('http://example.com/fr/blog/re'));
		assert.ok(urls.includes('http://example.com/fr/guides/intro'));
	});
}

describe('i18n fallback with trailingSlash: always', () => {
	let urls: string[];

	before(async () => {
		const fixture = await loadFixture({
			root: './fixtures/i18n-fallback/',
			outDir: './dist/trailing-slash-always/',
			trailingSlash: 'always',
		});
		await fixture.build();
		const data = await readXML(fixture.readFile('/sitemap-0.xml'));
		urls = data.urlset.url.map((url: { loc: string[] }) => url.loc[0]);
	});

	it('includes fallback locale pages of dynamic routes', async () => {
		assert.equal(urls.includes('http://example.com/fr/blog/one/'), true);
		assert.equal(urls.includes('http://example.com/fr/blog/two/'), true);
	});
});
