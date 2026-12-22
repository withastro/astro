import * as assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import testAdapter from './test-adapter.ts';
import { type Fixture, loadFixture } from './test-utils.ts';

const root = './fixtures/url-import-suffix-shared/';

function getLinkedStylesheet(html: string): string {
	const href = cheerio.load(html)('link[rel="stylesheet"]').attr('href');
	assert.ok(href, 'Expected the page to link a stylesheet');
	return href;
}

/** Returns the URL of `panel.css` that the client code contains */
async function getStylesheetInClientCode(fixture: Fixture): Promise<string> {
	for (const file of await fixture.readdir('/_astro')) {
		if (!file.endsWith('.js')) continue;
		const code = await fixture.readFile(`/_astro/${file}`);
		const href = /\/_astro\/panel\.[\w-]+\.css/.exec(code)?.[0];
		if (href) return href;
	}
	assert.fail('Expected client code with the URL of a stylesheet');
}

describe('CSS imported with ?url on one page and as a side effect on another', () => {
	describe('with inlined stylesheets', () => {
		let fixture: Fixture;

		before(async () => {
			fixture = await loadFixture({
				root,
				outDir: './dist/inlined/',
				build: { inlineStylesheets: 'always' },
			});
			await fixture.build();
		});

		it('emits the file that a page links', async () => {
			const href = getLinkedStylesheet(await fixture.readFile('/url/index.html'));
			assert.match(await fixture.readFile(href), /\.button/);
		});

		it('inlines the stylesheet on the page that imports it as a side effect', async () => {
			const $ = cheerio.load(await fixture.readFile('/index.html'));
			assert.equal($('link[rel="stylesheet"]').length, 0);
			assert.match($('style').text(), /\.button/);
		});
	});

	describe('with external stylesheets', () => {
		it('emits the file that a client script links', async () => {
			const fixture = await loadFixture({
				root,
				outDir: './dist/external/',
				build: { inlineStylesheets: 'never' },
			});
			await fixture.build();
			const href = await getStylesheetInClientCode(fixture);
			assert.match(await fixture.readFile(href), /\.panel/);
		});

		it('emits the file that an on-demand page links when a prerendered page shares it', async () => {
			const fixture = await loadFixture({
				root,
				outDir: './dist/server/',
				output: 'server',
				adapter: testAdapter(),
				build: { inlineStylesheets: 'never' },
			});
			await fixture.build();
			const app = await fixture.loadTestAdapterApp();
			const response = await app.render(new Request('http://example.com/url'));
			const href = getLinkedStylesheet(await response.text());
			assert.match(await fixture.readFile(`/client${href}`), /\.button/);
		});
	});
});
