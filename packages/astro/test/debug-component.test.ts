import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { load } from 'cheerio';
import { type Fixture, loadFixture } from './test-utils.ts';

describe('<Debug />', () => {
	let fixture: Fixture;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/debug-component/',
			outDir: './dist/debug-component/',
		});
		await fixture.build();
	});

	it('Works in markdown pages', async () => {
		const html = await fixture.readFile('/posts/first/index.html');
		const $ = load(html);
		assert.equal($('.astro-debug-name').text(), '"x"');
		assert.equal(JSON.parse($('.astro-debug code').text()).article.frontmatter.slug, 'first');
	});
});
