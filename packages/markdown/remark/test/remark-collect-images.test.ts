import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { visit } from 'unist-util-visit';
import {
	createMarkdownProcessor,
	type MarkdownRenderer,
	type RehypePlugin,
} from '../dist/index.js';

describe('collect images', async () => {
	let processor: MarkdownRenderer;
	let processorWithHastProperties: MarkdownRenderer;

	before(async () => {
		processor = await createMarkdownProcessor({ image: { domains: ['example.com'] } });

		const addImageProps: RehypePlugin = () => (tree) => {
			visit(tree, 'element', (node) => {
				if (node.tagName === 'img') {
					node.properties.className = ['image-class'];
					node.properties.htmlFor = ['some-id'];
				}
			});
		};

		processorWithHastProperties = await createMarkdownProcessor({
			rehypePlugins: [addImageProps],
		});
	});

	it('should collect inline image paths', async () => {
		const markdown = `Hello ![inline image url](./img.png)`;
		const fileURL = new URL('file.md', import.meta.url);

		const {
			code,
			metadata: { localImagePaths, remoteImagePaths },
		} = await processor.render(markdown, { fileURL });

		assert.equal(
			code,
			'<p>Hello <img __ASTRO_IMAGE_="{&#x22;src&#x22;:&#x22;./img.png&#x22;,&#x22;alt&#x22;:&#x22;inline image url&#x22;,&#x22;index&#x22;:0}"></p>',
		);

		assert.deepEqual(localImagePaths, ['./img.png']);
		assert.deepEqual(remoteImagePaths, []);
	});

	it('should collect allowed remote image paths', async () => {
		const markdown = `Hello ![inline remote image url](https://example.com/example.png)`;
		const fileURL = new URL('file.md', import.meta.url);

		const {
			code,
			metadata: { localImagePaths, remoteImagePaths },
		} = await processor.render(markdown, { fileURL });
		assert.equal(
			code,
			`<p>Hello <img __ASTRO_IMAGE_="{&#x22;inferSize&#x22;:true,&#x22;src&#x22;:&#x22;https://example.com/example.png&#x22;,&#x22;alt&#x22;:&#x22;inline remote image url&#x22;,&#x22;index&#x22;:0}"></p>`,
		);

		assert.deepEqual(localImagePaths, []);
		assert.deepEqual(remoteImagePaths, ['https://example.com/example.png']);
	});

	it('should not collect other remote image paths', async () => {
		const markdown = `Hello ![inline remote image url](https://google.com/google.png)`;
		const fileURL = new URL('file.md', import.meta.url);

		const {
			code,
			metadata: { localImagePaths, remoteImagePaths },
		} = await processor.render(markdown, { fileURL });
		assert.equal(
			code,
			`<p>Hello <img src="https://google.com/google.png" alt="inline remote image url"></p>`,
		);

		assert.deepEqual(localImagePaths, []);
		assert.deepEqual(remoteImagePaths, []);
	});

	it('should add image paths from definition', async () => {
		const markdown = `Hello ![image ref][img-ref] ![remote image ref][remote-img-ref]\n\n[img-ref]: ./img.webp\n[remote-img-ref]: https://example.com/example.jpg`;
		const fileURL = new URL('file.md', import.meta.url);

		const { code, metadata } = await processor.render(markdown, { fileURL });

		assert.equal(
			code,
			'<p>Hello <img __ASTRO_IMAGE_="{&#x22;src&#x22;:&#x22;./img.webp&#x22;,&#x22;alt&#x22;:&#x22;image ref&#x22;,&#x22;index&#x22;:0}"> <img __ASTRO_IMAGE_="{&#x22;inferSize&#x22;:true,&#x22;src&#x22;:&#x22;https://example.com/example.jpg&#x22;,&#x22;alt&#x22;:&#x22;remote image ref&#x22;,&#x22;index&#x22;:0}"></p>',
		);

		assert.deepEqual(metadata.localImagePaths, ['./img.webp']);
		assert.deepEqual(metadata.remoteImagePaths, ['https://example.com/example.jpg']);
	});

	const localImages = [
		['./100%.png', './100%.png'],
		['./a%zz.png', './a%zz.png'],
		['./100%20%.png', './100 %.png'],
		['./100%20%zz.png', './100 %zz.png'],
		['./%C3.png', './%C3.png'],
		['./x%20y.png', './x y.png'],
		['./caf%C3%A9.png', './café.png'],
		['./100%-%C3.png', './100%-%C3.png'],
		['./café-%C3.png', './café-%C3.png'],
		['./caf%C3%A9%C3.png', './café%C3.png'],
	];

	for (const [url, path] of localImages) {
		it(`should collect the percent-encoded local image \`${url}\``, async () => {
			const fileURL = new URL('file.md', import.meta.url);

			const { code, metadata } = await processor.render(`![alt](${url})`, { fileURL });

			assert.deepEqual(metadata.localImagePaths, [path]);
			assert.ok(code.includes(`__ASTRO_IMAGE_="{&#x22;src&#x22;:&#x22;${path}&#x22;`));
		});
	}

	it('should number spellings of one decoded path together', async () => {
		const markdown = `![first](./a%zz.png) ![second](./a%25zz.png)`;
		const fileURL = new URL('file.md', import.meta.url);

		const { code, metadata } = await processor.render(markdown, { fileURL });

		assert.deepEqual(metadata.localImagePaths, ['./a%zz.png']);
		const markers = Array.from(code.matchAll(/__ASTRO_IMAGE_="([^"]*)"/g), ([, marker]) =>
			JSON.parse(marker.replaceAll('&#x22;', '"')),
		);
		assert.deepEqual(
			markers.map(({ alt, index }) => ({ alt, index })),
			[
				{ alt: 'first', index: 0 },
				{ alt: 'second', index: 1 },
			],
		);
	});

	it('should not treat an unparseable http(s) URL as a local image', async () => {
		const markdown = `![bad](https://exam%ple.com/a.png)`;
		const fileURL = new URL('file.md', import.meta.url);

		const { code, metadata } = await processor.render(markdown, { fileURL });

		assert.deepEqual(metadata.localImagePaths, []);
		assert.deepEqual(metadata.remoteImagePaths, []);
		assert.ok(code.includes('<img src="https://exam%ple.com/a.png" alt="bad">'));
	});

	it('should handle remote image paths with a literal `%`', async () => {
		const markdown = `![a](https://example.com/100%.png) ![b](https://other.org/badge-100%-green.svg)`;
		const fileURL = new URL('file.md', import.meta.url);

		const { code, metadata } = await processor.render(markdown, { fileURL });

		assert.deepEqual(metadata.localImagePaths, []);
		assert.deepEqual(metadata.remoteImagePaths, ['https://example.com/100%.png']);
		assert.ok(code.includes('&#x22;src&#x22;:&#x22;https://example.com/100%.png&#x22;'));
		assert.ok(code.includes('<img src="https://other.org/badge-100%25-green.svg" alt="b">'));
	});

	it('should add image paths with a literal `%` from definition', async () => {
		const markdown = `![image ref][img-ref]\n\n[img-ref]: ./100%.png`;
		const fileURL = new URL('file.md', import.meta.url);

		const { code, metadata } = await processor.render(markdown, { fileURL });

		assert.deepEqual(metadata.localImagePaths, ['./100%.png']);
		assert.ok(code.includes('__ASTRO_IMAGE_="{&#x22;src&#x22;:&#x22;./100%.png&#x22;'));
	});

	it('should preserve className as HTML class attribute', async () => {
		const markdown = `Hello ![image with class](./img.png)`;
		const fileURL = new URL('file.md', import.meta.url);

		const { code } = await processorWithHastProperties.render(markdown, { fileURL });

		assert.equal(
			code,
			'<p>Hello <img class="image-class" for="some-id" __ASTRO_IMAGE_="{&#x22;src&#x22;:&#x22;./img.png&#x22;,&#x22;alt&#x22;:&#x22;image with class&#x22;,&#x22;index&#x22;:0}"></p>',
		);
	});
});
