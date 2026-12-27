import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import { type Fixture, loadFixture } from './test-utils.ts';

describe('Content layer remote images', () => {
	let fixture: Fixture;

	before(async () => {
		fixture = await loadFixture({ root: './fixtures/content-layer-remote-images/' });
		await fixture.build();
	});

	it('renders remote images of entries without a filePath', async () => {
		const $ = cheerio.load(await fixture.readFile('/index.html'));
		const img = $('img');

		assert.equal(img.attr('src'), 'https://example.com/image.png?optimized');
		assert.equal(img.attr('alt'), 'A remote image');
		assert.equal(img.attr('width'), '300');
		assert.equal(img.attr('height'), '200');
	});
});
