import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import * as cheerio from 'cheerio';
import parseSrcset from 'parse-srcset';
import { type Fixture, loadFixture } from './test-utils.ts';

// Asset bundling
describe('Assets', () => {
	let fixture: Fixture;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/astro-assets/',
			outDir: './dist/astro-assets/',
			cacheDir: './node_modules/.astro-test/astro-assets/',
		});
		await fixture.build();
	});

	it('built the base image', async () => {
		const html = await fixture.readFile('/index.html');
		const $ = cheerio.load(html);
		const imgPath = $('img').attr('src')!;
		const data = await fixture.readFile(imgPath);
		assert.equal(!!data, true);
	});

	it('built the 2x image', async () => {
		const html = await fixture.readFile('/index.html');
		const $ = cheerio.load(html);
		const srcset = $('img').attr('srcset')!;
		const candidates = parseSrcset(srcset);
		const match = candidates.find((a) => a.d === 2)!;
		const data = await fixture.readFile(match.url);
		assert.equal(!!data, true);
	});

	it('built the 3x image', async () => {
		const html = await fixture.readFile('/index.html');
		const $ = cheerio.load(html);
		const srcset = $('img').attr('srcset')!;
		const candidates = parseSrcset(srcset);
		const match = candidates.find((a) => a.d === 3)!;
		const data = await fixture.readFile(match.url);
		assert.equal(!!data, true);
	});

	it('built image from an import specifier', async () => {
		const html = await fixture.readFile('/index.html');
		const $ = cheerio.load(html);
		const src = $('#import-no-url').attr('src')!;
		const data = await fixture.readFile(src);
		assert.equal(!!data, true);
	});

	it('built image from an import specifier using ?url', async () => {
		const html = await fixture.readFile('/index.html');
		const $ = cheerio.load(html);
		const src = $('#import-url').attr('src')!;
		const data = await fixture.readFile(src);
		assert.equal(!!data, true);
	});

	it('serves the page and optimized WebP image with a third-party logger in dev', async (t) => {
		const messages: string[] = [];
		t.mock.method(console, 'debug', (message: string) => messages.push(message));
		const server = await fixture.startDevServer({
			logger: { entrypoint: './src/logger.mjs' },
			logLevel: 'info',
		});
		t.after(() => server.stop());
		const page = await fixture.fetch('/');
		assert.equal(page.status, 200);
		const $ = cheerio.load(await page.text());
		const src = $('#test-image').attr('src');
		assert.ok(src);
		const image = await fixture.fetch(src);
		assert.equal(image.status, 200);
		assert.equal(image.headers.get('content-type'), 'image/webp');
		assert.match(stripVTControlCharacters(messages.join('\n')), /astro-assets \[200\] \/ /);
	});
});
