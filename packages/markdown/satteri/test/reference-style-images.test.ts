import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
	createSatteriMarkdownProcessor,
	satteri,
	type SatteriMarkdownProcessorOptions,
} from '../dist/index.js';

const SHARED = { syntaxHighlight: false, shikiConfig: {} } as const;

const PAGE_PATH = path.resolve('project', 'src', 'pages', 'index.mdx');

async function renderMarkdown(content: string, opts?: SatteriMarkdownProcessorOptions) {
	const processor = await createSatteriMarkdownProcessor(opts);
	return processor.render(content);
}

async function renderMdx(content: string) {
	const renderer = await satteri().createMdxRenderer!(SHARED, { optimize: false });
	return renderer.process(content, PAGE_PATH, {});
}

describe('satteri reference-style images', () => {
	it('collects local image paths from reference-style image definitions', async () => {
		const { metadata } = await renderMarkdown('![x][logo]\n\n[logo]: ./logo.png');
		assert.deepEqual(metadata.localImagePaths, ['./logo.png']);
		assert.deepEqual(metadata.remoteImagePaths, []);
	});

	it('resolves definitions that appear before the reference', async () => {
		const { metadata } = await renderMarkdown('[logo]: ./logo.png\n\n![x][logo]');
		assert.deepEqual(metadata.localImagePaths, ['./logo.png']);
	});

	it('collects remote image paths from allowed reference-style image definitions', async () => {
		const { metadata } = await renderMarkdown(
			'![x][logo]\n\n[logo]: https://example.com/logo.png',
			{ image: { domains: ['example.com'] } },
		);
		assert.deepEqual(metadata.localImagePaths, []);
		assert.deepEqual(metadata.remoteImagePaths, ['https://example.com/logo.png']);
	});

	it('collects paths from collapsed and shortcut image references', async () => {
		const { metadata } = await renderMarkdown(
			'![foo][]\n\n![bar]\n\n[foo]: ./foo.png\n[bar]: ./bar.png',
		);
		assert.deepEqual(metadata.localImagePaths, ['./foo.png', './bar.png']);
	});

	it('keeps document order when inline and reference-style images are mixed', async () => {
		const { metadata } = await renderMarkdown(
			'![a](./inline.png)\n\n![b][ref]\n\n[ref]: ./ref.png',
		);
		assert.deepEqual(metadata.localImagePaths, ['./inline.png', './ref.png']);
	});

	it('uses the first definition when an identifier is duplicated', async () => {
		const { code, metadata } = await renderMarkdown(
			'![a][ref]\n\n[ref]: ./first.png\n[ref]: ./second.png',
		);
		assert.deepEqual(metadata.localImagePaths, ['./first.png']);
		assert.match(code, /first\.png/);
		assert.doesNotMatch(code, /second\.png/);
	});

	it('ignores references without a matching definition', async () => {
		const { code, metadata } = await renderMarkdown('![x][missing]');
		assert.deepEqual(metadata.localImagePaths, []);
		assert.deepEqual(metadata.remoteImagePaths, []);
		assert.doesNotMatch(code, /__ASTRO_IMAGE_/);
	});

	it('marks reference-style images for Astro image processing', async () => {
		const { code } = await renderMarkdown('![x][logo]\n\n[logo]: ./logo.png');
		assert.match(code, /__ASTRO_IMAGE_/);
	});

	it('converts reference-style images to astro-image in MDX', async () => {
		const { code } = await renderMdx('![x][logo]\n\n[logo]: ./logo.png');
		assert.match(code, /astro:assets/);
		assert.match(code, /astro-image/);
		assert.match(code, /import .* from "\.\/logo\.png"/);
	});
});
