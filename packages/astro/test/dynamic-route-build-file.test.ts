import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import { type Fixture, loadFixture } from './test-utils.ts';

describe('build.format=file with dynamic routes', () => {
	let fixture: Fixture;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/dynamic-route-build-file',
			build: {
				format: 'file',
			},
			outDir: './dist/dynamic-route-build-file/',
		});
		await fixture.build();
	});

	it('Outputs a slug of undefined as the index.html', async () => {
		const html = await fixture.readFile('/index.html');
		const $ = cheerio.load(html);
		assert.equal($('h1').text(), 'Astro Store');
	});

	it('preserves a literal index segment in a rest parameter', async () => {
		const html = await fixture.readFile('/products/index.html');
		assert.equal(cheerio.load(html)('h1').text(), 'Product index');
	});
});
