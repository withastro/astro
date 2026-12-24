import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import testAdapter from 'astro/_internal/test/test-adapter';
import mdx from '@astrojs/mdx';
import { load } from 'cheerio';
import type { EnvironmentOptions } from 'vite';
import { type Fixture, loadFixture } from './test-utils.ts';

const wrapperId = /\.mdx\?astroPropagatedAssets$/;
const manifestId = '\0virtual:astro:manifest';

for (const [inlineStylesheets, combineWithManifest] of [
	['always', false],
	['never', false],
	['always', true],
] as const) {
	describe(`Co-chunked content (inlineStylesheets: ${inlineStylesheets}, shared manifest: ${combineWithManifest})`, () => {
		let fixture: Fixture;
		let render: (request: Request) => Promise<Response>;
		const wrapperChunks = new Map<string, string>();

		function environmentOptions(name: string): EnvironmentOptions {
			return {
				build: {
					rolldownOptions: {
						output: {
							chunkFileNames(chunk) {
								if (chunk.name === 'content-wrappers') {
									return combineWithManifest
										? 'chunks/content-wrappers.mjs'
										: `chunks/content-wrappers-${name}.mjs`;
								}
								return 'chunks/[name]-[hash].mjs';
							},
							codeSplitting: {
								groups: [
									{
										name: 'content-wrappers',
										test: (id) => wrapperId.test(id) || (combineWithManifest && id === manifestId),
									},
								],
							},
						},
					},
				},
			};
		}

		before(async () => {
			fixture = await loadFixture({
				root: new URL('./fixtures/content-propagation-chunks/', import.meta.url),
				output: 'server',
				adapter: testAdapter(),
				integrations: [mdx()],
				outDir: `./dist/${inlineStylesheets}-${combineWithManifest}/`,
				build: { inlineStylesheets },
				vite: {
					environments: {
						prerender: environmentOptions('prerender'),
						ssr: environmentOptions('ssr'),
					},
					plugins: [
						{
							name: 'check-content-wrappers',
							generateBundle(_, bundle) {
								for (const chunk of Object.values(bundle)) {
									if (
										chunk.type === 'chunk' &&
										chunk.moduleIds.filter((id) => wrapperId.test(id)).length === 2
									) {
										assert.equal(chunk.moduleIds.includes(manifestId), combineWithManifest);
										wrapperChunks.set(this.environment.name, chunk.fileName);
									}
								}
							},
						},
					],
				},
			});
			await fixture.build();
			const app = await fixture.loadTestAdapterApp();
			render = (request) => app.render(request);
		});

		for (const environment of ['ssr', 'prerender'] as const) {
			for (const [own, other] of [
				['first', 'second'],
				['second', 'first'],
			]) {
				it(`renders only the ${own} entry's stylesheet in ${environment}`, async () => {
					assert.ok(wrapperChunks.has(environment), 'Both wrappers should share a chunk');
					if (combineWithManifest) {
						assert.equal(wrapperChunks.get('ssr'), wrapperChunks.get('prerender'));
					}

					const html =
						environment === 'ssr'
							? await (await render(new Request(`http://example.com/${own}`))).text()
							: await fixture.readFile(`/client/static/${own}/index.html`);
					const $ = load(html);
					assert.equal($(`.post-${own}`).text(), own);

					const css =
						inlineStylesheets === 'always'
							? $('head style').text()
							: (
									await Promise.all(
										$('head link[rel=stylesheet]')
											.toArray()
											.map(({ attribs }) => fixture.readFile(`/client${attribs.href}`)),
									)
								).join('\n');
					assert.ok(css.includes(`.post-${own}`), css);
					assert.ok(!css.includes(`.post-${other}`), css);
				});
			}
		}
	});
}
