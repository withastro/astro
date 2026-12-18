import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import { type DevServer, type Fixture, loadFixture } from './test-utils.ts';

describe('Scripts', () => {
	describe('Build', () => {
		let fixture: Fixture;
		before(async () => {
			fixture = await loadFixture({
				root: './fixtures/astro-scripts/',
				vite: {
					build: {
						assetsInlineLimit: 0,
					},
				},
				outDir: './dist/astro-scripts-build/',
			});
			await fixture.build();
		});

		it('Renders scripts in place', async () => {
			const html = await fixture.readFile('/external/index.html');
			const $ = cheerio.load(html);

			assert.equal($('head script').length, 1);
			assert.equal($('body script').length, 2);
		});

		it('Inline page builds the scripts each as its own entry', async () => {
			let inline = await fixture.readFile('/inline/index.html');
			let $ = cheerio.load(inline);
			let $el = $('script');

			assert.equal($el.length, 2);
		});

		it('External page using non-hoist scripts that are modules are built standalone', async () => {
			let external = await fixture.readFile('/external-no-hoist/index.html');
			let $ = cheerio.load(external);

			assert.equal($('script').length, 1);

			// test 2: inside assets
			let entryURL = $('script').attr('src')!;
			assert.equal(entryURL.includes('_astro/'), true);
		});

		it('External page using non-hoist scripts that are not modules are built standalone', async () => {
			let external = await fixture.readFile('/external-no-hoist-classic/index.html');
			let $ = cheerio.load(external);

			// test 1: there is 1 scripts
			assert.equal($('script').length, 1);

			// test 2: inside assets
			let entryURL = $('script').attr('src')!;
			assert.equal(entryURL.includes('_astro/'), true);
		});

		it('Scripts added via import.meta.glob are hoisted', async () => {
			let glob = await fixture.readFile('/glob/index.html');
			let $ = cheerio.load(glob);

			assert.equal($('script[type="module"]').length > 0, true);
		});

		it('Styles imported by scripts are included on the page', async () => {
			let html = await fixture.readFile('/with-styles/index.html');
			let $ = cheerio.load(html);

			// Imported styles + tailwind
			assert.equal($('link[rel=stylesheet]').length, 2);
		});

		it('Scripts in Fragment slots are processed when another slot is unused', async () => {
			let html = await fixture.readFile('/fragment-slot-script/index.html');
			let $ = cheerio.load(html);

			assert.equal($('script').length, 1, 'script should be rendered');
		});

		it('Scripts rendered via Astro.slots.render() preserve their position', async () => {
			let html = await fixture.readFile('/slot-render-script-position/index.html');
			let $ = cheerio.load(html);

			assert.equal($('script').length, 1, 'script should be rendered');
			// The script should stay inside the <li> next to its component content,
			// not be hoisted out of the <ol>.
			assert.equal($('li script').length, 1, 'script should be inside the <li>');
			assert.equal($('ol script').length, 1, 'script should be inside the <ol>');
		});

		describe('Inlining', () => {
			// eslint-disable-next-line @typescript-eslint/no-shadow
			let fixture: Fixture;
			before(async () => {
				fixture = await loadFixture({
					root: './fixtures/astro-scripts/',
					outDir: './dist/astro-scripts-inlining/',
				});
				await fixture.build();
			});

			it('External page builds the scripts to a single bundle', async () => {
				let external = await fixture.readFile('/external/index.html');
				let $ = cheerio.load(external);

				assert.equal($('script').length, 3);

				let el = $('script').get(1);
				assert.equal($(el).attr('src'), undefined, 'This should have been inlined');
				let externalEntryJS = $(el).text();

				assert.ok(externalEntryJS);
			});
		});
	});

	describe('Dev', () => {
		let fixture: Fixture;
		let devServer: DevServer;
		before(async () => {
			fixture = await loadFixture({
				root: './fixtures/astro-scripts/',
				integrations: [
					{
						name: 'test-script-injection-with-injected-route',
						hooks: {
							'astro:config:setup': ({ injectRoute, injectScript }) => {
								injectScript('page', `import '/src/scripts/something.js';`);
								injectRoute({ pattern: 'injected-route', entrypoint: 'src/external-page.astro' });
							},
						},
					},
				],
				vite: {
					build: {
						assetsInlineLimit: 0,
					},
				},
				outDir: './dist/astro-scripts-dev/',
			});
			devServer = await fixture.startDevServer();
		});

		after(async () => {
			await devServer.stop();
		});

		it('Scripts added via import.meta.glob are hoisted', async () => {
			let res = await fixture.fetch('/glob');
			let html = await res.text();
			let $ = cheerio.load(html);

			let found = 0;
			let moduleScripts = $('script[type=module][src]');
			moduleScripts.each((_i, el) => {
				if (
					$(el).attr('src')!.includes('Glob/GlobComponent.astro?astro&type=script&index=0&lang.ts')
				) {
					found++;
				}
			});
			assert.equal(found, 1);
		});

		it('Using injectScript does not interfere', async () => {
			let res = await fixture.fetch('/inline-in-page');
			let html = await res.text();
			let $ = cheerio.load(html);
			let found = 0;
			let moduleScripts = $('script[type=module][src]');
			moduleScripts.each((_i, el) => {
				if ($(el).attr('src')!.includes('?astro&type=script&index=0&lang.ts')) {
					found++;
				}
			});
			assert.equal(found, 1);
		});

		it('Injected scripts are injected to injected routes', async () => {
			let res = await fixture.fetch('/injected-route');
			let html = await res.text();
			let $ = cheerio.load(html);
			let found = 0;
			let moduleScripts = $('script[type=module][src]');
			moduleScripts.each((_i, el) => {
				if ($(el).attr('src')!.includes('@id/astro:scripts/page.js')) {
					found++;
				}
			});
			assert.equal(found, 1);
		});
	});
});
