import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import type { AstroIntegration } from '../dist/types/public/integrations.js';
import testAdapter from './test-adapter.ts';
import { testExternalImageService } from './test-external-image-service.ts';
import { testImageService } from './test-image-service.ts';
import { type Fixture, loadFixture } from './test-utils.ts';

describe('astro:assets - delete images that are unused', () => {
	let fixture: Fixture;

	describe('build ssg', () => {
		before(async () => {
			fixture = await loadFixture({
				root: './fixtures/core-image-deletion/',
				image: {
					service: testImageService(),
				},
				outDir: './dist/image-deletion-build-ssg/',
			});

			await fixture.build();
		});

		it('should delete images that are only used for optimization', async () => {
			const imagesOnlyOptimized = await fixture.glob('_astro/onlyone.*.*');
			assert.equal(imagesOnlyOptimized.length, 1);
		});

		it('should not delete images that are used in other contexts', async () => {
			const imagesUsedElsewhere = await fixture.glob('_astro/twoofus.*.*');
			assert.equal(imagesUsedElsewhere.length, 2);
		});

		it('should not delete images that are also used through query params', async () => {
			const imagesUsedElsewhere = await fixture.glob('_astro/url.*.*');
			assert.equal(imagesUsedElsewhere.length, 2);
		});

		it('should delete MDX images only used for optimization', async () => {
			const imagesOnlyOptimized = await fixture.glob('_astro/mdxDontExist.*.*');
			assert.equal(imagesOnlyOptimized.length, 1);
		});

		it('should always keep Markdoc images', async () => {
			const imagesUsedElsewhere = await fixture.glob('_astro/markdocStillExists.*.*');
			assert.equal(imagesUsedElsewhere.length, 2);
		});

		it('should delete imported images whose src is never used', async () => {
			assert.equal((await fixture.glob('_astro/globAwaited.*.*')).length, 0);
			assert.equal((await fixture.glob('_astro/globSibling.*.*')).length, 0);
		});

		it('should keep imported images whose src is used', async () => {
			const $ = cheerio.load(await fixture.readFile('/glob/index.html'));
			const src = $('img').attr('src')!;
			assert.match(src, /^\/_astro\/globUsed\.[^/]+\.jpg$/);
			assert.ok(fixture.pathExists(src));
		});

		it('should keep imported images that client CSS references through url()', async () => {
			assert.equal((await fixture.glob('_astro/globClientCss.*.jpg')).length, 1);
		});

		it('should keep imported images that page CSS references through url()', async () => {
			assert.equal((await fixture.glob('_astro/globPageCss.*.jpg')).length, 1);
		});

		it('should keep SVG components whose src is used', async () => {
			const $ = cheerio.load(await fixture.readFile('/svg/index.html'));
			const src = $('#svg-component').attr('src')!;
			assert.match(src, /^\/_astro\/svgComponent\.[^/]+\.svg$/);
			assert.ok(fixture.pathExists(src));
		});

		it('should not delete an image whose identical copy is only used for optimization', async () => {
			const $ = cheerio.load(await fixture.readFile('/duplicate/index.html'));
			const src = $('#duplicate').attr('src')!;
			assert.ok(fixture.pathExists(src));
			assert.ok(fixture.pathExists($('#duplicate-copy').attr('src')!));
		});

		it('should generate images optimized in getStaticPaths', async () => {
			const $ = cheerio.load(await fixture.readFile('/paths/one/index.html'));
			const src = $('#from-paths').attr('src')!;
			assert.match(src, /^\/_astro\/staticPaths\.[^_/]+_[^_/]+\.webp$/);
			assert.ok(fixture.pathExists(src));
			assert.equal((await fixture.glob('_astro/staticPaths.*.*')).length, 1);
		});

		it('should generate images optimized outside of a render', async () => {
			const $ = cheerio.load(await fixture.readFile('/outside-render/index.html'));
			const src = $('#outside-render').attr('src')!;
			assert.match(src, /^\/_astro\/outsideRender\.[^_/]+_[^_/]+\.webp$/);
			assert.ok(fixture.pathExists(src));
			assert.equal((await fixture.glob('_astro/outsideRender.*.*')).length, 1);
		});
	});

	describe('build ssg with an external image service', () => {
		before(async () => {
			fixture = await loadFixture({
				root: './fixtures/core-image-deletion/',
				image: {
					service: testExternalImageService(),
				},
				outDir: './dist/image-deletion-build-ssg-external/',
			});

			await fixture.build();
		});

		it('should keep originals that the external service fetches at request time', async () => {
			const $ = cheerio.load(await fixture.readFile('/index.html'));
			const srcs = $('img')
				.map((_, el) => $(el).attr('src')!)
				.get()
				.filter((src) => src.startsWith('/.cdn/images'));
			assert.ok(srcs.length > 0);
			for (const src of srcs) {
				const original = new URL(src, 'http://x').searchParams.get('url')!;
				assert.ok(fixture.pathExists(original), `${original} should exist`);
			}
		});
	});

	describe('build ssg with a prerenderer wrapping the default one', () => {
		let imagesAtTeardown: string[] | undefined;

		before(async () => {
			const integration: AstroIntegration = {
				name: 'wrapping-prerenderer',
				hooks: {
					'astro:build:start': ({ setPrerenderer }) => {
						setPrerenderer((defaultPrerenderer) => ({
							name: 'wrapping-prerenderer',
							setup: () => defaultPrerenderer.setup!(),
							async getStaticPaths() {
								// Wrappers can work on the paths, as long as they pass `metadata` through.
								const result = await defaultPrerenderer.getStaticPaths();
								if (Array.isArray(result)) throw new Error('Expected { paths, metadata }');
								const { paths, metadata } = result;
								return {
									paths: paths.filter((path) => path.pathname !== '/outside-render'),
									metadata,
								};
							},
							render: (request, options) => defaultPrerenderer.render(request, options),
							async teardown() {
								imagesAtTeardown = await fixture.glob('_astro/onlyone.*.webp');
								await defaultPrerenderer.teardown?.();
							},
						}));
					},
				},
			};
			fixture = await loadFixture({
				root: './fixtures/core-image-deletion/',
				integrations: [integration],
				image: {
					service: testImageService(),
				},
				outDir: './dist/image-deletion-build-ssg-wrapped/',
				cacheDir: './node_modules/.astro-test/image-deletion-build-ssg-wrapped/',
			});
			await fs.promises.rm(new URL(fixture.config.cacheDir), { recursive: true, force: true });

			await fixture.build();
		});

		it('generates images before teardown', () => {
			assert.equal(imagesAtTeardown?.length, 1);
		});

		it('builds only the paths the wrapper returns', () => {
			assert.equal(fixture.pathExists('/outside-render/index.html'), false);
			assert.equal(fixture.pathExists('/index.html'), true);
		});

		it("generates images with the default prerenderer's image service", async () => {
			assert.equal((await fixture.glob('_astro/onlyone.*.webp')).length, 1);
			assert.equal((await fixture.glob('_astro/onlyone.*.*')).length, 1);
		});

		it('generates images from getImage() in getStaticPaths()', async () => {
			const $ = cheerio.load(await fixture.readFile('/paths/one/index.html'));
			const src = $('#from-paths').attr('src')!;
			assert.match(src, /^\/_astro\/staticPaths\.[^_/]+_[^_/]+\.webp$/);
			assert.ok(fixture.pathExists(src));
			assert.equal((await fixture.glob('_astro/staticPaths.*.*')).length, 1);
		});
	});

	describe('build ssg with a prerenderer that does not report referenced images', () => {
		before(async () => {
			const integration: AstroIntegration = {
				name: 'untracked-prerenderer',
				hooks: {
					'astro:build:start': ({ setPrerenderer }) => {
						setPrerenderer((defaultPrerenderer) => ({
							...defaultPrerenderer,
							name: 'untracked-prerenderer',
							async render(request, options) {
								const result = await defaultPrerenderer.render(request, options);
								if (result instanceof Response || !result.metadata) return result;
								const { referencedImages: _, ...metadata } = result.metadata;
								return { ...result, metadata };
							},
						}));
					},
				},
			};
			fixture = await loadFixture({
				root: './fixtures/core-image-deletion/',
				integrations: [integration],
				image: {
					service: testImageService(),
				},
				outDir: './dist/image-deletion-build-ssg-untracked/',
				cacheDir: './node_modules/.astro-test/image-deletion-build-ssg-untracked/',
			});
			await fs.promises.rm(new URL(fixture.config.cacheDir), { recursive: true, force: true });

			await fixture.build();
		});

		it('should keep imported images whose src may be used', async () => {
			assert.equal((await fixture.glob('_astro/globAwaited.*.*')).length, 1);
			assert.equal((await fixture.glob('_astro/globSibling.*.*')).length, 1);
		});
	});

	describe('build ssg with server islands', () => {
		before(async () => {
			fixture = await loadFixture({
				root: './fixtures/core-image-deletion-islands/',
				adapter: testAdapter(),
				image: {
					service: testImageService(),
				},
				outDir: './dist/image-deletion-build-ssg-islands/',
			});

			await fixture.build();
		});

		it('should keep images rendered by a server island', async () => {
			assert.equal((await fixture.glob('client/_astro/island.*.jpg')).length, 1);
		});
	});

	describe('build ssr', () => {
		before(async () => {
			fixture = await loadFixture({
				root: './fixtures/core-image-deletion-ssr/',
				output: 'server',
				adapter: testAdapter(),
				image: {
					service: testImageService(),
				},
				outDir: './dist/image-deletion-build-ssr/',
			});

			await fixture.build();
		});

		it('should delete prerendered images that are only used for optimization', async () => {
			const imagesOnlyOptimized = await fixture.glob('client/_astro/onlyone.*.*');
			assert.equal(imagesOnlyOptimized.length, 1);
		});

		it('should not delete prerendered images that are used in other contexts', async () => {
			const imagesUsedElsewhere = await fixture.glob('client/_astro/twoofus.*.*');
			assert.equal(imagesUsedElsewhere.length, 2);
		});

		it('should not delete images that are used in both a prerendered and an SSR page', async () => {
			const imagesUsedInBoth = await fixture.glob('client/_astro/shared.*.*');
			assert.equal(imagesUsedInBoth.length, 2);
		});

		it('should delete prerendered imported images whose src is never used', async () => {
			assert.equal((await fixture.glob('client/_astro/prerenderUnused.*.*')).length, 0);
		});

		it('should optimize images on demand once the build is done', async () => {
			const app = await fixture.loadTestAdapterApp();
			const response = await app.render(new Request('http://example.com/ssr-image'));
			const $ = cheerio.load(await response.text());
			assert.match($('img').attr('src')!, /^\/_image\?/);
		});
	});
});
