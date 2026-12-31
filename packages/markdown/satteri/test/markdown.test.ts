import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { HastPluginDefinition, MdastPluginDefinition } from 'satteri';
import { createSatteriMarkdownProcessor, satteri, satteriHeadingIdsPlugin } from '../dist/index.js';

describe('satteri markdown', () => {
	it('renders basic markdown', async () => {
		const processor = await createSatteriMarkdownProcessor();
		const { code } = await processor.render('# Title\n\nSome **bold** text.');
		assert.match(code, /<h1 id="title">Title<\/h1>/);
		assert.match(code, /<strong>bold<\/strong>/);
	});

	it('collects headings into metadata', async () => {
		const processor = await createSatteriMarkdownProcessor();
		const { metadata } = await processor.render(
			'# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six',
		);
		assert.deepEqual(metadata.headings, [
			{ depth: 1, slug: 'one', text: 'One' },
			{ depth: 2, slug: 'two', text: 'Two' },
			{ depth: 3, slug: 'three', text: 'Three' },
			{ depth: 4, slug: 'four', text: 'Four' },
			{ depth: 5, slug: 'five', text: 'Five' },
			{ depth: 6, slug: 'six', text: 'Six' },
		]);
	});

	it('applies GFM by default', async () => {
		const processor = await createSatteriMarkdownProcessor();
		const { code } = await processor.render('Visit https://example.com today');
		assert.match(code, /<a href="https:\/\/example\.com"/);
	});

	it('disables GFM when `gfm: false`', async () => {
		const processor = await createSatteriMarkdownProcessor({ gfm: false });
		const { code } = await processor.render('Visit https://example.com today');
		assert.ok(!code.includes('<a '));
	});

	it('applies smart punctuation by default', async () => {
		const processor = await createSatteriMarkdownProcessor();
		const { code } = await processor.render('He said "hello"');
		assert.match(code, /“hello”/);
	});

	it('disables smart punctuation when `smartypants: false`', async () => {
		const processor = await createSatteriMarkdownProcessor({ smartypants: false });
		const { code } = await processor.render('He said "hello"');
		assert.ok(code.includes('"hello"'));
	});

	it('accepts a granular options object for `smartPunctuation`', async () => {
		const renderer = await satteri({
			features: { smartPunctuation: { dashes: false } },
		}).createRenderer({});
		const { code } = await renderer.render('He said "hello" -- really');
		assert.match(code, /“hello”/);
		assert.ok(code.includes('--'));
	});

	it('collects local image paths into metadata', async () => {
		const processor = await createSatteriMarkdownProcessor();
		const { metadata } = await processor.render('![alt](./local.png)');
		assert.deepEqual(metadata.localImagePaths, ['./local.png']);
	});

	it('collects reference-style image paths into metadata', async () => {
		const processor = await createSatteriMarkdownProcessor({
			image: { domains: ['example.com'] },
		});
		const { code, metadata } = await processor.render(
			'![full][Local] ![collapsed][] ![shortcut] ![remote][remote]\n\n' +
				'[local]: ./local.png\n[collapsed]: ./collapsed.png\n[shortcut]: ./shortcut.png\n' +
				'[remote]: https://example.com/remote.png',
		);
		assert.deepEqual(metadata.localImagePaths, [
			'./local.png',
			'./collapsed.png',
			'./shortcut.png',
		]);
		assert.deepEqual(metadata.remoteImagePaths, ['https://example.com/remote.png']);
		assert.equal(code.match(/__ASTRO_IMAGE_/g)?.length, 4);
	});

	it('lets user plugins read heading IDs when `satteriHeadingIdsPlugin()` runs first', async () => {
		let seenId: unknown;
		const readIdPlugin: HastPluginDefinition = {
			name: 'read-heading-id',
			element: {
				filter: ['h1'],
				visit(node) {
					seenId = node.properties?.id;
				},
			},
		};
		const processor = await createSatteriMarkdownProcessor({
			hastPlugins: [satteriHeadingIdsPlugin(), readIdPlugin],
		});
		await processor.render('# Hello world');
		assert.equal(seenId, 'hello-world');
	});

	it('does not duplicate headings when `satteriHeadingIdsPlugin()` runs as a user plugin too', async () => {
		const processor = await createSatteriMarkdownProcessor({
			hastPlugins: [satteriHeadingIdsPlugin()],
		});
		const { metadata } = await processor.render('## Some text\n\n## Some text');
		assert.deepEqual(metadata.headings, [
			{ depth: 2, slug: 'some-text', text: 'Some text' },
			{ depth: 2, slug: 'some-text-1', text: 'Some text' },
		]);
	});

	describe('image URL percent-encoding', () => {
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
			it(`collects and marks the local image \`${url}\``, async () => {
				const processor = await createSatteriMarkdownProcessor();
				const { code, metadata } = await processor.render(`![alt](${url})`);
				assert.deepEqual(metadata.localImagePaths, [path]);
				assert.ok(code.includes('<img __ASTRO_IMAGE_='));
				assert.ok(code.includes(`&quot;src&quot;:&quot;${path}&quot;`));
			});
		}

		it('collects and marks a reference-style image with a literal `%`', async () => {
			const processor = await createSatteriMarkdownProcessor();
			const { code, metadata } = await processor.render('![alt][ref]\n\n[ref]: ./100%.png');
			assert.deepEqual(metadata.localImagePaths, ['./100%.png']);
			assert.ok(code.includes('&quot;src&quot;:&quot;./100%.png&quot;'));
		});

		it('numbers spellings of one decoded path together', async () => {
			const processor = await createSatteriMarkdownProcessor();
			const { code, metadata } = await processor.render(
				'![first](./a%zz.png) ![second](./a%25zz.png)',
			);
			assert.deepEqual(metadata.localImagePaths, ['./a%zz.png']);
			const markers = Array.from(code.matchAll(/__ASTRO_IMAGE_="([^"]*)"/g), ([, marker]) =>
				JSON.parse(marker.replaceAll('&quot;', '"')),
			);
			assert.deepEqual(
				markers.map(({ alt, index }) => ({ alt, index })),
				[
					{ alt: 'first', index: 0 },
					{ alt: 'second', index: 1 },
				],
			);
		});

		it('does not treat an unparseable http(s) URL as a local image', async () => {
			const processor = await createSatteriMarkdownProcessor();
			const { code, metadata } = await processor.render('![bad](https://exam%ple.com/a.png)');
			assert.deepEqual(metadata.localImagePaths, []);
			assert.deepEqual(metadata.remoteImagePaths, []);
			assert.match(code, /<img src="https:\/\/exam%ple\.com\/a\.png" alt="bad">/);
		});

		it('collects and marks an allowed remote image with a literal `%`', async () => {
			const processor = await createSatteriMarkdownProcessor({
				image: { domains: ['example.com'] },
			});
			const { code, metadata } = await processor.render('![alt](https://example.com/100%.png)');
			assert.deepEqual(metadata.remoteImagePaths, ['https://example.com/100%.png']);
			assert.ok(code.includes('&quot;src&quot;:&quot;https://example.com/100%.png&quot;'));
		});

		it('leaves a disallowed remote image with a literal `%` as a plain `<img>`', async () => {
			const processor = await createSatteriMarkdownProcessor({
				image: { domains: ['example.com'] },
			});
			const { code, metadata } = await processor.render(
				'![alt](https://other.org/badge-100%-green.svg)',
			);
			assert.deepEqual(metadata.localImagePaths, []);
			assert.deepEqual(metadata.remoteImagePaths, []);
			assert.match(code, /<img src="https:\/\/other\.org\/badge-100%25-green\.svg" alt="alt">/);
		});
	});

	it('resets heading slugs across multiple renders when `satteriHeadingIdsPlugin()` is reused', async () => {
		const plugin = satteriHeadingIdsPlugin();
		const processor = await createSatteriMarkdownProcessor({
			hastPlugins: [plugin],
		});
		const first = await processor.render('## Introduction\n\n## Summary');
		const second = await processor.render('## Introduction\n\n## Summary');
		assert.deepEqual(first.metadata.headings, [
			{ depth: 2, slug: 'introduction', text: 'Introduction' },
			{ depth: 2, slug: 'summary', text: 'Summary' },
		]);
		assert.deepEqual(second.metadata.headings, [
			{ depth: 2, slug: 'introduction', text: 'Introduction' },
			{ depth: 2, slug: 'summary', text: 'Summary' },
		]);
	});

	it('keeps heading slugs isolated across concurrent renders with async plugins', async () => {
		let isFirstHeading = true;
		const asyncPlugin: HastPluginDefinition = {
			name: 'async-plugin',
			element: {
				filter: ['h1'],
				async visit() {
					if (isFirstHeading) {
						isFirstHeading = false;
						await new Promise((resolve) => setTimeout(resolve, 20));
					}
				},
			},
		};
		const processor = await createSatteriMarkdownProcessor({
			hastPlugins: [asyncPlugin, satteriHeadingIdsPlugin()],
		});
		const [first, second] = await Promise.all([
			processor.render('# Introduction'),
			processor.render('# Introduction'),
		]);
		assert.deepEqual(first.metadata.headings, [
			{ depth: 1, slug: 'introduction', text: 'Introduction' },
		]);
		assert.deepEqual(second.metadata.headings, [
			{ depth: 1, slug: 'introduction', text: 'Introduction' },
		]);
	});

	it('respects heading IDs set by a user hast plugin in both DOM and `headings`', async () => {
		const setIdPlugin: HastPluginDefinition = {
			name: 'set-heading-id',
			element: {
				filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
				visit(node, ctx) {
					ctx.setProperty(node, 'id', 'custom-id');
				},
			},
		};
		const processor = await createSatteriMarkdownProcessor({
			hastPlugins: [setIdPlugin],
		});
		const { code, metadata } = await processor.render('# Title');
		assert.match(code, /<h1 id="custom-id">Title<\/h1>/);
		assert.deepEqual(metadata.headings, [{ depth: 1, slug: 'custom-id', text: 'Title' }]);
	});

	it('collects image paths after user mdast plugins resolve them', async () => {
		const resolveImage: MdastPluginDefinition = {
			name: 'resolve-image',
			image(node, ctx) {
				if (node.url === './unresolved.png') {
					ctx.setProperty(node, 'url', './resolved.png');
				}
			},
		};
		const processor = await createSatteriMarkdownProcessor({
			mdastPlugins: [resolveImage],
		});
		const { metadata } = await processor.render('![alt](./unresolved.png)');
		assert.deepEqual(metadata.localImagePaths, ['./resolved.png']);
	});

	it('lets a plugin read seeded frontmatter and modify it through ctx.data', async () => {
		const injectPlugin: MdastPluginDefinition = {
			name: 'inject-frontmatter',
			heading(_node, ctx) {
				const astro = ctx.data.astro!;
				astro.frontmatter.injected = String(astro.frontmatter.title).toUpperCase();
			},
		};
		const processor = await createSatteriMarkdownProcessor({
			mdastPlugins: [injectPlugin],
		});
		const { metadata } = await processor.render('# Heading', {
			frontmatter: { title: 'hello' },
		});
		assert.equal(metadata.frontmatter.title, 'hello');
		assert.equal(metadata.frontmatter.injected, 'HELLO');
	});

	it('accepts conditional plugin factories', async () => {
		const mdUppercasePlugin: MdastPluginDefinition = {
			name: 'mdx-uppercase',
			text(node, ctx) {
				ctx.setProperty(node, 'value', node.value.toUpperCase());
			},
		};

		const satteriProcessor = satteri({
			mdastPlugins: [(ctx) => (ctx.sourceFormat === 'markdown' ? [mdUppercasePlugin] : null)],
		});

		const processor = await createSatteriMarkdownProcessor({
			mdastPlugins: satteriProcessor.options.mdastPlugins,
		});

		const { code } = await processor.render('Hello');

		assert.match(code, /<p>HELLO<\/p>/);
	});

	describe('with `features.directive`', () => {
		it('keeps text after colons that no plugin handles as a directive', async () => {
			const renderer = await satteri({ features: { directive: true } }).createRenderer({});
			const { code } = await renderer.render(
				'Meeting at 12:30\n\nAspect ratio 16:9\n\nVersion:beta\n\n**01:15**\n\nSee :abbr[*HTML*]{title="h"}',
			);
			assert.match(code, /<p>Meeting at 12:30<\/p>/);
			assert.match(code, /<p>Aspect ratio 16:9<\/p>/);
			assert.match(code, /<p>Version:beta<\/p>/);
			assert.match(code, /<p><strong>01:15<\/strong><\/p>/);
			assert.match(code, /<p>See :abbr\[<em>HTML<\/em>\]\{title="h"\}<\/p>/);
		});

		it('renders text directives that a plugin maps to an element', async () => {
			const renderer = await satteri({
				features: { directive: true },
				mdastPlugins: [
					{
						name: 'abbr',
						textDirective(node, ctx) {
							ctx.setField(node, 'data', { hName: 'abbr' });
						},
					},
				],
			}).createRenderer({});
			const { code } = await renderer.render('See :abbr[HTML]');
			assert.match(code, /<p>See <abbr>HTML<\/abbr><\/p>/);
		});
	});
});
