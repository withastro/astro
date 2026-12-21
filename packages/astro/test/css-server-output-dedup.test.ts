import * as assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import testAdapter from './test-adapter.ts';
import { loadFixture, type App, type Fixture } from './test-utils.ts';

// https://github.com/withastro/astro/issues/17298
describe('CSS deduplication between prerender and SSR environments', () => {
	let fixture: Fixture;
	let app: App;

	async function stylesheetHrefs(html: string): Promise<string[]> {
		const $ = cheerio.load(html);
		return $('link[rel=stylesheet]')
			.toArray()
			.map((el) => $(el).attr('href'))
			.filter((href): href is string => typeof href === 'string');
	}

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/css-server-output-dedup/',
			output: 'server',
			adapter: testAdapter(),
			build: {
				inlineStylesheets: 'never',
			},
		});
		await fixture.build();
		app = await fixture.loadTestAdapterApp();
	});

	it('emits a single CSS file for a layout shared by prerendered and server-rendered pages', async () => {
		const assets = await fixture.readdir('/client/_astro');
		const cssFiles = assets.filter((f) => f.endsWith('.css'));
		// One file for the shared layout CSS, one for the CSS unique to the
		// server-rendered /special page.
		assert.equal(cssFiles.length, 2, `Expected 2 CSS files, found: ${cssFiles.join(', ')}`);
	});

	it('references the same shared CSS file from every page', async () => {
		const assets = await fixture.readdir('/client/_astro');
		const cssFiles = assets.filter((f) => f.endsWith('.css'));

		const staticHrefs = await stylesheetHrefs(await fixture.readFile('/client/index.html'));
		assert.equal(staticHrefs.length, 1);
		const sharedHref = staticHrefs[0];

		const aboutHrefs = await stylesheetHrefs(await fixture.readFile('/client/about/index.html'));
		assert.deepEqual(aboutHrefs, [sharedHref]);

		const response = await app.render(new Request('http://example.com/dynamic/foo'));
		const dynamicHrefs = await stylesheetHrefs(await response.text());
		assert.deepEqual(dynamicHrefs, [sharedHref]);

		assert.ok(
			cssFiles.includes(sharedHref.replace('/_astro/', '')),
			`Shared stylesheet ${sharedHref} should exist in the build output`,
		);
	});

	it('keeps CSS that is unique to a server-rendered page', async () => {
		const staticHrefs = await stylesheetHrefs(await fixture.readFile('/client/index.html'));
		const sharedHref = staticHrefs[0];

		const response = await app.render(new Request('http://example.com/special'));
		const specialHrefs = await stylesheetHrefs(await response.text());

		assert.ok(
			specialHrefs.includes(sharedHref),
			`/special should link the shared stylesheet, found: ${specialHrefs.join(', ')}`,
		);
		const uniqueHrefs = specialHrefs.filter((href) => href !== sharedHref);
		assert.equal(
			uniqueHrefs.length,
			1,
			`/special should link exactly one unique stylesheet, found: ${specialHrefs.join(', ')}`,
		);

		const uniqueCss = await fixture.readFile(`/client${uniqueHrefs[0]}`);
		assert.ok(
			uniqueCss.includes('special-marker'),
			'The unique stylesheet should contain the styles of the /special page',
		);
	});
});

// https://github.com/withastro/astro/issues/19112
describe('CSS inlining between prerender and SSR environments with inlineStylesheets: "always"', () => {
	let fixture: Fixture;
	let app: App;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/css-server-output-dedup/',
			output: 'server',
			adapter: testAdapter(),
			build: {
				inlineStylesheets: 'always',
			},
			vite: {
				plugins: [
					{
						name: 'test-ssr-css-target',
						configEnvironment(name) {
							if (name === 'ssr') {
								return { build: { cssTarget: 'es2024' } };
							}
							if (name === 'prerender') {
								return { build: { cssTarget: 'esnext' } };
							}
						},
					},
				],
			},
		});
		await fixture.build();
		app = await fixture.loadTestAdapterApp();
	});

	it('does not inline a shared stylesheet twice on prerendered pages when SSR cssTarget differs', async () => {
		const html = await fixture.readFile('/client/index.html');
		const $ = cheerio.load(html);
		const styles = $('style')
			.toArray()
			.map((el) => $(el).html() ?? '')
			.join('\n');

		assert.equal(
			styles.match(/background-color/g)?.length ?? 0,
			1,
			`Expected shared stylesheet to be inlined once, got:\n${styles}`,
		);
		assert.ok(!styles.includes('--lightningcss-light'));

		const response = await app.render(new Request('http://example.com/special'));
		const specialHtml = await response.text();
		const $special = cheerio.load(specialHtml);
		const specialStyles = $special('style')
			.toArray()
			.map((el) => $special(el).html() ?? '')
			.join('\n');

		assert.ok(specialStyles.includes('special-marker'));
	});
});
