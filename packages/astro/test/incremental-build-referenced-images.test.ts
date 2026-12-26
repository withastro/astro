import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import type { AstroIntegration } from '../dist/types/public/integrations.js';
import { type Fixture, loadFixture } from './test-utils.ts';

describe('experimental.incrementalBuild untransformed image references', () => {
	const root = new URL('./fixtures/incremental-build-referenced-images/', import.meta.url);
	const cacheFile = new URL('node_modules/.astro/incremental-build.json', root);
	let fixture: Fixture;
	let originalPath: string | undefined;

	before(async () => {
		fs.rmSync(new URL('dist/', root), { recursive: true, force: true });
		fs.rmSync(new URL('node_modules/.astro/', root), { recursive: true, force: true });
		fixture = await loadFixture({
			root,
			outDir: './dist/referenced-images/',
			output: 'static',
			experimental: {
				incrementalBuild: true,
			},
		});

		await fixture.build();
		const $ = cheerio.load(await fixture.readFile('/cached/x/index.html'));
		originalPath = $('img').attr('src');
	});

	it('preserves an original image referenced by a restored page', async () => {
		const src = originalPath;
		assert.ok(src, 'expected the cached page to reference an image');
		assert.ok(fixture.pathExists(src), 'original image should exist after the warm build');

		const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf-8'));
		const pathEntry = cache.routes['src/pages/cached/[slug].astro'].paths['/cached/x'];
		assert.ok(
			pathEntry.referencedImages?.length > 0,
			'the path should record its untransformed image references',
		);

		await fixture.build();
		assert.ok(
			fixture.pathExists(src),
			'original image referenced by the restored page should still be emitted',
		);
	});
});

describe('experimental.incrementalBuild with a prerenderer that did not report referenced images', () => {
	const root = new URL('./fixtures/incremental-build-referenced-images/', import.meta.url);
	let fixture: Fixture;
	let reportsReferences = false;

	before(async () => {
		fs.rmSync(new URL('node_modules/.astro/', root), { recursive: true, force: true });
		const integration: AstroIntegration = {
			name: 'untracked-prerenderer',
			hooks: {
				'astro:build:start': ({ setPrerenderer }) => {
					setPrerenderer((defaultPrerenderer) => ({
						...defaultPrerenderer,
						name: 'untracked-prerenderer',
						async render(request, options) {
							const result = await defaultPrerenderer.render(request, options);
							if (reportsReferences || result instanceof Response || !result.metadata) {
								return result;
							}
							const { referencedImages: _, ...metadata } = result.metadata;
							return { ...result, metadata };
						},
					}));
				},
			},
		};
		fixture = await loadFixture({
			root,
			outDir: './dist/referenced-images-untracked/',
			output: 'static',
			integrations: [integration],
			experimental: {
				incrementalBuild: true,
			},
		});

		await fixture.build();
		reportsReferences = true;
		await fixture.build();
	});

	it('keeps images referenced by a page restored from an untracked render', async () => {
		const $ = cheerio.load(await fixture.readFile('/plain/x/index.html'));
		const src = $('img').attr('src')!;
		assert.match(src, /^\/_astro\/plain\.[^/]+\.jpg$/);
		assert.ok(fixture.pathExists(src));
	});
});

describe('experimental.incrementalBuild with a restored page that references no images', () => {
	const root = new URL('./fixtures/incremental-build-referenced-images/', import.meta.url);
	let fixture: Fixture;

	before(async () => {
		fs.rmSync(new URL('node_modules/.astro/', root), { recursive: true, force: true });
		fixture = await loadFixture({
			root,
			outDir: './dist/referenced-images-none/',
			output: 'static',
			experimental: {
				incrementalBuild: true,
			},
		});

		await fixture.build();
		await fixture.build();
	});

	it('still deletes imported images whose src is never used', async () => {
		assert.equal((await fixture.glob('_astro/unused.*.*')).length, 0);
	});
});
