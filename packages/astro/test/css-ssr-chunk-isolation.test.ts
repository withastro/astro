import * as assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import testAdapter from './test-adapter.ts';
import { type App, type Fixture, loadFixture } from './test-utils.ts';

async function getPageCss(fixture: Fixture, app: App, pathname: string): Promise<string> {
	const response = await app.render(new Request(`http://example.com${pathname}`));
	const html = await response.text();
	const $ = cheerio.load(html);
	const parts: string[] = [];
	$('style').each((_i, el) => {
		parts.push($(el).text());
	});
	const hrefs = $('link[rel=stylesheet]')
		.toArray()
		.map((el) => $(el).attr('href'))
		.filter((href): href is string => typeof href === 'string');
	for (const href of hrefs) {
		parts.push(await fixture.readFile(`/client${href}`));
	}
	return parts.join('\n');
}

// https://github.com/withastro/astro/issues/18762
describe('SSR CSS isolation', () => {
	describe('imported page boundary (default chunking)', () => {
		let fixture: Fixture;
		let app: App;

		before(async () => {
			fixture = await loadFixture({
				root: './fixtures/css-ssr-chunk-isolation/',
				outDir: './dist/css-ssr-chunk-isolation-boundary/',
				output: 'server',
				adapter: testAdapter(),
				build: { inlineStylesheets: 'always' },
			});
			await fixture.build();
			app = await fixture.loadTestAdapterApp();
		});

		it('propagates CSS to a wrapper page without leaking into unrelated pages importing astro:config/server', async () => {
			const aboutCss = await getPageCss(fixture, app, '/about');
			assert.match(aboutCss, /\.about-only/);
			assert.match(aboutCss, /\.widget-b/);
			assert.doesNotMatch(aboutCss, /\.widget-a/);
			assert.doesNotMatch(aboutCss, /\.admin-only/);

			const bnAboutCss = await getPageCss(fixture, app, '/bn/about');
			assert.match(bnAboutCss, /\.about-only/);
			assert.match(bnAboutCss, /\.widget-b/);
			assert.doesNotMatch(bnAboutCss, /\.widget-a/);
			assert.doesNotMatch(bnAboutCss, /\.admin-only/);

			const adminCss = await getPageCss(fixture, app, '/admin');
			assert.match(adminCss, /\.admin-only/);
			assert.doesNotMatch(adminCss, /\.about-only/);
			assert.doesNotMatch(adminCss, /\.widget-a/);
			assert.doesNotMatch(adminCss, /\.widget-b/);
		});
	});

	for (const inlineStylesheets of ['always', 'never'] as const) {
		describe(`co-chunked SSR routes (inlineStylesheets: ${inlineStylesheets})`, () => {
			let fixture: Fixture;
			let app: App;

			before(async () => {
				fixture = await loadFixture({
					root: './fixtures/css-ssr-chunk-isolation/',
					outDir: `./dist/css-ssr-chunk-isolation-cochunk-${inlineStylesheets}/`,
					output: 'server',
					adapter: testAdapter(),
					build: { inlineStylesheets },
					vite: {
						environments: {
							ssr: {
								build: {
									rolldownOptions: {
										output: {
											codeSplitting: {
												minSize: 50_000,
												groups: [
													{
														name: 'entrypoints',
														test: /src[\\/](pages|components|layouts)/,
														minSize: 0,
													},
												],
											},
										},
									},
								},
							},
						},
					},
				});
				await fixture.build();
				app = await fixture.loadTestAdapterApp();
			});

			it('attributes only each route’s own CSS when pages share a server chunk', async () => {
				const indexCss = await getPageCss(fixture, app, '/');
				assert.match(indexCss, /\.base/);
				assert.match(indexCss, /\.widget-a/);
				assert.doesNotMatch(indexCss, /\.widget-b/);
				assert.doesNotMatch(indexCss, /\.about-only/);
				assert.doesNotMatch(indexCss, /\.admin-only/);

				const aboutCss = await getPageCss(fixture, app, '/about');
				assert.match(aboutCss, /\.base/);
				assert.match(aboutCss, /\.widget-b/);
				assert.match(aboutCss, /\.about-only/);
				assert.doesNotMatch(aboutCss, /\.widget-a/);
				assert.doesNotMatch(aboutCss, /\.admin-only/);

				const adminCss = await getPageCss(fixture, app, '/admin');
				assert.match(adminCss, /\.admin-only/);
				assert.doesNotMatch(adminCss, /\.base/);
				assert.doesNotMatch(adminCss, /\.widget-a/);
				assert.doesNotMatch(adminCss, /\.widget-b/);
				assert.doesNotMatch(adminCss, /\.about-only/);

				const plainCss = await getPageCss(fixture, app, '/plain');
				assert.equal(plainCss.trim(), '');

				const nestedIndexCss = await getPageCss(fixture, app, '/nested');
				assert.match(nestedIndexCss, /\.nested-index/);
				assert.doesNotMatch(nestedIndexCss, /\.index-two/);
				assert.doesNotMatch(nestedIndexCss, /\.widget-a/);

				const indexTwoCss = await getPageCss(fixture, app, '/index-2');
				assert.match(indexTwoCss, /\.index-two/);
				assert.doesNotMatch(indexTwoCss, /\.nested-index/);
				assert.doesNotMatch(indexTwoCss, /\.widget-a/);
			});

			it('preserves user JS chunking without leaving pure-CSS JS chunks in the server output', async () => {
				const chunks = await fixture.readdir('/server/chunks');
				assert.ok(
					chunks.some((file) => file.startsWith('entrypoints_')),
					`Expected shared entrypoints JS chunk, found: ${chunks.join(', ')}`,
				);
				assert.ok(
					!chunks.some((file) => file.startsWith('WidgetA') || file.startsWith('WidgetB')),
					`Did not expect extra JS chunks for pure CSS modules, found: ${chunks.join(', ')}`,
				);
			});
		});
	}
});
