import { strict as assert } from 'node:assert';
import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { glob } from '../../../dist/content/loaders/glob.js';
import { defineCollection } from '../../../dist/content/config.js';
import { ContentLayer } from '../../../dist/content/content-layer.js';
import { MutableDataStore } from '../../../dist/content/mutable-data-store.js';
import { AstroLogger } from '../../../dist/core/logger/core.js';
import {
	createTempDir,
	createTestConfigObserver,
	createMinimalSettings,
	createMarkdownEntryType,
} from './test-helpers.ts';

/**
 * A markdown entry type that also exposes a `getRenderFunction`, so it exercises
 * the eager/deferred render branches of the glob loader (the base helper omits it).
 */
function createRenderableMarkdownEntryType() {
	return {
		...createMarkdownEntryType(),
		getRenderFunction: async () => async (entry: any) => ({
			html: `rendered: ${entry.body ?? ''}`,
			metadata: {},
		}),
	};
}

describe('Glob Loader', () => {
	const root = new URL('../../fixtures/content-layer/', import.meta.url);

	it('loads markdown files with glob pattern', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			spacecraft: defineCollection({
				loader: glob({ pattern: '*.md', base: 'src/content/space' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('spacecraft');
		assert.ok(entries.length > 0);

		// Check that columbia exists
		const columbia = entries.find((e) => e.id === 'columbia');
		assert.ok(columbia);
		assert.ok(columbia.body);
		assert.ok(columbia.body.includes('Space Shuttle Columbia'));
		assert.equal(columbia.filePath!.replace(/\\/g, '/'), 'src/content/space/columbia.md');
	});

	it('retains entries with numeric slug across multiple syncs', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			spacecraft: defineCollection({
				loader: glob({ pattern: '*.md', base: 'src/content/space' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		// First sync
		await contentLayer.sync();
		const numericEntry1 = store.values('spacecraft').find((e) => e.id === '20260624');
		assert.ok(numericEntry1, 'Numeric slug entry should exist after first sync');
		const count1 = store.values('spacecraft').length;

		// Second sync — the bug caused entries with numeric slugs to be dropped here
		await contentLayer.sync();
		const numericEntry2 = store.values('spacecraft').find((e) => e.id === '20260624');
		assert.ok(numericEntry2, 'Numeric slug entry should persist after second sync');
		const count2 = store.values('spacecraft').length;

		assert.equal(count1, count2, 'Entry count should be stable across syncs');
	});

	for (const deferRender of [false, true]) {
		it(`updates renamed entries with unchanged contents (deferRender: ${deferRender})`, async (t) => {
			const tempDir = createTempDir();
			t.after(() => rmSync(tempDir, { recursive: true, force: true }));
			const contentDir = join(fileURLToPath(tempDir), 'src', 'content', 'posts');
			mkdirSync(contentDir, { recursive: true });
			writeFileSync(join(contentDir, 'original.md'), '---\nslug: stable\n---\nUnchanged');

			const store = new MutableDataStore();
			const settings = createMinimalSettings(tempDir, {
				contentEntryTypes: [createRenderableMarkdownEntryType()],
			});
			const logger = new AstroLogger({
				destination: { write: () => true },
				level: 'silent',
			});
			const collections = {
				posts: defineCollection({
					loader: glob({ pattern: '*.md', base: 'src/content/posts', deferRender }),
				}),
			};
			const contentLayer = new ContentLayer({
				settings,
				logger,
				store,
				contentConfigObserver: createTestConfigObserver(collections),
			});

			await contentLayer.sync();
			assert.equal(store.get('posts', 'stable')?.filePath, 'src/content/posts/original.md');
			const digest = store.get('posts', 'stable')?.digest;
			assert.ok(digest);
			renameSync(join(contentDir, 'original.md'), join(contentDir, 'renamed.md'));

			await contentLayer.sync();
			assert.equal(store.get('posts', 'stable')?.filePath, 'src/content/posts/renamed.md');
			assert.equal(store.get('posts', 'stable')?.digest, digest);
			assert.equal(store.values('posts').length, 1);
			if (deferRender) {
				const imports = readFileSync(new URL('.astro/content-modules.mjs', tempDir), 'utf-8');
				assert.ok(imports.includes('src/content/posts/renamed.md'));
				assert.ok(!imports.includes('src/content/posts/original.md'));
			}
		});
	}

	it('handles negative matches in glob pattern', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			probes: defineCollection({
				loader: glob({ pattern: ['*.md', '!voyager-*'], base: 'src/data/space-probes' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('probes');
		assert.equal(entries.length, 6);

		// Verify voyager probes are excluded
		assert.ok(entries.every((e) => !e.id.startsWith('voyager')));

		// Check that other probes exist
		const cassini = entries.find((e) => e.id === 'cassini');
		assert.ok(cassini);
	});

	it('retains body by default', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			spacecraftWithBody: defineCollection({
				loader: glob({ pattern: '*.md', base: 'src/content/space' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('spacecraftWithBody');
		assert.ok(entries.length > 0);

		const entry = entries[0];
		assert.ok(entry.body);
		assert.ok(entry.body.length > 0);
	});

	it('clears body when retainBody is false', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			spacecraftNoBody: defineCollection({
				loader: glob({ pattern: '*.md', base: 'src/content/space', retainBody: false }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('spacecraftNoBody');
		assert.ok(entries.length > 0);

		const entry = entries[0];
		assert.equal(entry.body, undefined);
	});

	it('eagerly renders renderable entries during sync by default', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root, {
			contentEntryTypes: [createRenderableMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			spacecraft: defineCollection({
				loader: glob({ pattern: '*.md', base: 'src/content/space' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const columbia = store.values('spacecraft').find((e) => e.id === 'columbia');
		assert.ok(columbia);
		// Rendered HTML is stored eagerly, and the entry is not deferred
		assert.ok(columbia.rendered);
		assert.ok(columbia.rendered.html.includes('rendered:'));
		assert.equal(columbia.deferredRender, undefined);
	});

	it('defers rendering of renderable entries when deferRender is true', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root, {
			contentEntryTypes: [createRenderableMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			spacecraft: defineCollection({
				loader: glob({ pattern: '*.md', base: 'src/content/space', deferRender: true }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const columbia = store.values('spacecraft').find((e) => e.id === 'columbia');
		assert.ok(columbia);
		// Rendering is deferred: no rendered HTML is stored, entry is marked deferred
		assert.equal(columbia.deferredRender, true);
		assert.equal(columbia.rendered, undefined);
		// The body is still retained so it can be rendered on demand
		assert.ok(columbia.body);
	});

	it('does not defer non-renderable data entries when deferRender is true', async () => {
		const store = new MutableDataStore();

		const yamlEntryType = {
			extensions: ['.yaml', '.yml'],
			getEntryInfo: ({ contents }: any) => ({ data: { value: contents.trim() }, body: '' }),
		};

		const settings = createMinimalSettings(root, {
			config: {
				root,
				srcDir: new URL('./src/', root),
			},
			dataEntryTypes: [yamlEntryType],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			numbersYaml: defineCollection({
				loader: glob({ pattern: 'src/data/glob-yaml/*', base: '.', deferRender: true }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('numbersYaml');
		assert.equal(entries.length, 3);
		// Data entries have no render function, so deferRender must not mark them deferred
		assert.ok(entries.every((e) => e.deferredRender === undefined));
	});

	it('loads YAML files with glob pattern', async () => {
		const store = new MutableDataStore();

		// Create custom YAML data entry type
		const yamlEntryType = {
			extensions: ['.yaml', '.yml'],
			getEntryInfo: ({ contents }: any) => {
				// Simple YAML parser
				const lines = contents.trim().split('\n');
				const data: Record<string, any> = {};
				lines.forEach((line: string) => {
					const colonIndex = line.indexOf(':');
					if (colonIndex > -1) {
						const key = line.substring(0, colonIndex).trim();
						const value = line
							.substring(colonIndex + 1)
							.trim()
							.replace(/["']/g, '');
						data[key] = value;
					}
				});
				return { data, body: '', slug: '' };
			},
		};

		const settings = createMinimalSettings(root, {
			config: {
				root,
				srcDir: new URL('./src/', root),
			},
			dataEntryTypes: [yamlEntryType],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			numbersYaml: defineCollection({
				loader: glob({ pattern: 'src/data/glob-yaml/*', base: '.' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('numbersYaml');
		assert.equal(entries.length, 3);

		const ids = entries.map((e) => e.id).sort();
		// The glob loader includes the path in the ID
		assert.deepEqual(ids, [
			'src/data/glob-yaml/one',
			'src/data/glob-yaml/three',
			'src/data/glob-yaml/two',
		]);
	});

	it('loads TOML files with glob pattern', async () => {
		const store = new MutableDataStore();

		// Create custom TOML data entry type
		const tomlEntryType = {
			extensions: ['.toml'],
			getEntryInfo: ({ contents }: any) => {
				// Simple TOML parser for key-value pairs
				const lines = contents.trim().split('\n');
				const data: Record<string, any> = {};
				lines.forEach((line: string) => {
					const equalIndex = line.indexOf('=');
					if (equalIndex > -1) {
						const key = line.substring(0, equalIndex).trim();
						const value = line
							.substring(equalIndex + 1)
							.trim()
							.replace(/["']/g, '');
						data[key] = value;
					}
				});
				return { data, body: '', slug: '' };
			},
		};

		const settings = createMinimalSettings(root, {
			config: {
				root,
				srcDir: new URL('./src/', root),
			},
			dataEntryTypes: [tomlEntryType],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			numbersToml: defineCollection({
				loader: glob({ pattern: 'src/data/glob-toml/*', base: '.' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('numbersToml');
		assert.equal(entries.length, 3);

		const ids = entries.map((e) => e.id).sort();
		// The glob loader includes the path in the ID
		assert.deepEqual(ids, [
			'src/data/glob-toml/one',
			'src/data/glob-toml/three',
			'src/data/glob-toml/two',
		]);
	});

	it('warns about missing directory', async () => {
		const store = new MutableDataStore();
		const warnings: string[] = [];
		const logger = new AstroLogger({
			destination: {
				write: (msg: any) => {
					if (msg.level === 'warn') {
						warnings.push(msg.message);
					}
					return true;
				},
			},
			level: 'info',
		});

		const settings = createMinimalSettings(root);

		const collections = {
			notADirectory: defineCollection({
				loader: glob({ pattern: '*', base: 'src/nonexistent' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		assert.ok(warnings.some((w) => w.includes('does not exist')));
	});

	it('warns about no matching files', async () => {
		const store = new MutableDataStore();
		const warnings: string[] = [];
		const logger = new AstroLogger({
			destination: {
				write: (msg: any) => {
					if (msg.level === 'warn') {
						warnings.push(msg.message);
					}
					return true;
				},
			},
			level: 'info',
		});

		const settings = createMinimalSettings(root);

		const collections = {
			nothingMatches: defineCollection({
				loader: glob({ pattern: 'nothingmatches/*', base: 'src/data' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		assert.ok(warnings.some((w) => w.includes('No files found matching')));
	});

	it('prunes stale entries when the last file in a collection is deleted', async () => {
		const tempDir = createTempDir();
		const contentDir = join(fileURLToPath(tempDir), 'src', 'content', 'posts');
		mkdirSync(contentDir, { recursive: true });
		writeFileSync(join(contentDir, 'post.md'), '---\ntitle: Post MD\n---\nContent MD');

		const store = new MutableDataStore();
		const settings = createMinimalSettings(tempDir, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			posts: defineCollection({
				loader: glob({ pattern: '*.md', base: 'src/content/posts' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();
		assert.equal(store.values('posts').length, 1);

		// Delete the only file, leaving the (still existing) directory in place
		rmSync(join(contentDir, 'post.md'));

		await contentLayer.sync();
		assert.equal(store.values('posts').length, 0);
	});

	it('throws on duplicate IDs when prerenderConflictBehavior is error', async () => {
		const tempDir = createTempDir();
		const contentDir = join(fileURLToPath(tempDir), 'src', 'content', 'posts');
		mkdirSync(contentDir, { recursive: true });
		writeFileSync(join(contentDir, 'post.md'), '---\ntitle: Post MD\n---\nContent MD');
		writeFileSync(join(contentDir, 'post.mdx'), '---\ntitle: Post MDX\n---\nContent MDX');

		const store = new MutableDataStore();
		const settings = createMinimalSettings(tempDir, {
			contentEntryTypes: [
				createMarkdownEntryType(),
				{ extensions: ['.mdx'], getEntryInfo: createMarkdownEntryType().getEntryInfo },
			],
			config: { prerenderConflictBehavior: 'error' },
		});

		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'info',
		});

		const collections = {
			posts: defineCollection({
				loader: glob({ pattern: '*.{md,mdx}', base: 'src/content/posts' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await assert.rejects(() => contentLayer.sync(), {
			name: 'DuplicateContentEntrySlugError',
		});
	});

	it('suppresses duplicate ID warning when prerenderConflictBehavior is ignore', async () => {
		const tempDir = createTempDir();
		const contentDir = join(fileURLToPath(tempDir), 'src', 'content', 'posts');
		mkdirSync(contentDir, { recursive: true });
		writeFileSync(join(contentDir, 'post.md'), '---\ntitle: Post MD\n---\nContent MD');
		writeFileSync(join(contentDir, 'post.mdx'), '---\ntitle: Post MDX\n---\nContent MDX');

		const store = new MutableDataStore();
		const settings = createMinimalSettings(tempDir, {
			contentEntryTypes: [
				createMarkdownEntryType(),
				{ extensions: ['.mdx'], getEntryInfo: createMarkdownEntryType().getEntryInfo },
			],
			config: { prerenderConflictBehavior: 'ignore' },
		});

		const warnings: string[] = [];
		const logger = new AstroLogger({
			destination: {
				write: (msg: any) => {
					if (msg.level === 'warn') {
						warnings.push(msg.message);
					}
					return true;
				},
			},
			level: 'info',
		});

		const collections = {
			posts: defineCollection({
				loader: glob({ pattern: '*.{md,mdx}', base: 'src/content/posts' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		// No duplicate warnings should be logged
		assert.ok(!warnings.some((w) => w.includes('post')));
	});

	// Colons are reserved in Windows filenames, so the file under test cannot be created there.
	it('loads files whose names contain a colon', {
		skip: process.platform === 'win32',
	}, async () => {
		const tempDir = createTempDir();
		const contentDir = join(fileURLToPath(tempDir), 'src', 'content', 'space');
		mkdirSync(contentDir, { recursive: true });
		writeFileSync(
			join(contentDir, 'Guide: Architecture.md'),
			'---\ntitle: Guide Architecture\n---\n\nA document with a colon in its filename.',
		);

		const store = new MutableDataStore();
		const errors: string[] = [];
		const settings = createMinimalSettings(tempDir, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: {
				write: (msg: any) => {
					if (msg.level === 'error') {
						errors.push(msg.message);
					}
					return true;
				},
			},
			level: 'info',
		});

		const collections = {
			spacecraft: defineCollection({
				loader: glob({ pattern: '*.md', base: 'src/content/space' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		// The colon-containing file should be loaded without errors
		assert.ok(!errors.some((e) => e.includes('The URL must be of scheme file')));

		const entries = store.values('spacecraft');
		const colonEntry = entries.find((e) => e.id === 'guide-architecture');
		assert.ok(colonEntry, 'Entry with colon in filename should be loaded');
		assert.ok(colonEntry.body?.includes('colon in its filename'));
	});

	it('propagates eager rendering errors so the build fails', async () => {
		const tempDir = createTempDir();
		const contentDir = join(fileURLToPath(tempDir), 'src', 'content', 'posts');
		mkdirSync(contentDir, { recursive: true });
		writeFileSync(join(contentDir, 'broken.md'), '---\ntitle: Broken\n---\nSome content');

		const failingEntryType = {
			...createMarkdownEntryType(),
			getRenderFunction: async () => async () => {
				throw new Error('render plugin exploded');
			},
		};

		const store = new MutableDataStore();
		const settings = createMinimalSettings(tempDir, {
			contentEntryTypes: [failingEntryType],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			posts: defineCollection({
				loader: glob({ pattern: '*.md', base: 'src/content/posts' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await assert.rejects(() => contentLayer.sync(), {
			message: 'render plugin exploded',
		});
	});

	it('loads files whose paths contain # or ?', async () => {
		const tempDir = createTempDir();
		const contentDir = join(fileURLToPath(tempDir), 'src', 'content', 'blog');
		mkdirSync(join(contentDir, 'f#'), { recursive: true });
		writeFileSync(
			join(contentDir, 'c#-basics.md'),
			'---\ntitle: C# basics\n---\n\nPattern matching in C#.',
		);
		writeFileSync(join(contentDir, 'f#', 'intro.md'), '---\ntitle: F# intro\n---\n\nIntro to F#.');
		// `?` is reserved in Windows filenames.
		if (process.platform !== 'win32') {
			writeFileSync(join(contentDir, 'why?.md'), '---\ntitle: Why\n---\n\nA question.');
		}

		const store = new MutableDataStore();
		const errors: string[] = [];
		const settings = createMinimalSettings(tempDir, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: {
				write: (msg: any) => {
					if (msg.level === 'error') {
						errors.push(msg.message);
					}
					return true;
				},
			},
			level: 'info',
		});

		const collections = {
			blog: defineCollection({
				loader: glob({ pattern: '**/*.md', base: 'src/content/blog' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		assert.deepEqual(errors, []);
		const entries = store.values('blog');
		const csharp = entries.find((e) => e.id === 'c-basics');
		assert.ok(csharp, 'Entry with # in filename should be loaded');
		assert.ok(csharp.body?.includes('Pattern matching in C#.'));
		assert.ok(
			entries.find((e) => e.id === 'f/intro'),
			'Entry inside a directory with # should be loaded',
		);
		if (process.platform !== 'win32') {
			assert.ok(
				entries.find((e) => e.id === 'why'),
				'Entry with ? in filename should be loaded',
			);
		}
	});
});

describe('Glob Loader watcher', () => {
	it('reloads changed files matched by a leading extglob pattern', async () => {
		const tempDir = createTempDir();
		const contentDir = join(fileURLToPath(tempDir), 'src', 'content');
		mkdirSync(join(contentDir, 'blog'), { recursive: true });
		mkdirSync(join(contentDir, 'hidden'), { recursive: true });
		const postPath = join(contentDir, 'blog', 'post.md');
		const hiddenPath = join(contentDir, 'hidden', 'secret.md');
		writeFileSync(postPath, '---\ntitle: Post\n---\nOriginal');
		writeFileSync(hiddenPath, '---\ntitle: Secret\n---\nHidden');

		const store = new MutableDataStore();
		const settings = createMinimalSettings(tempDir, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});
		const watcher = Object.assign(new EventEmitter(), { add: () => {} });

		const collections = {
			blog: defineCollection({
				loader: glob({ pattern: '!(hidden)/**/*.md', base: 'src/content' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
			watcher: watcher as any,
		});

		await contentLayer.sync();
		assert.deepEqual(
			store.values('blog').map((e) => e.id),
			['blog/post'],
		);

		writeFileSync(postPath, '---\ntitle: Post\n---\nUpdated');
		watcher.emit('change', postPath);
		watcher.emit('change', hiddenPath);
		await new Promise((resolve) => setTimeout(resolve, 100));

		const entries = store.values('blog');
		assert.deepEqual(
			entries.map((e) => e.id),
			['blog/post'],
		);
		assert.equal(entries[0].body?.trim(), 'Updated');
	});

	it('ignores changed files inside a directory excluded by a negation pattern', async () => {
		const tempDir = createTempDir();
		const contentDir = join(fileURLToPath(tempDir), 'src', 'content');
		mkdirSync(join(contentDir, 'blog'), { recursive: true });
		mkdirSync(join(contentDir, '_docs', 'sub'), { recursive: true });
		const postPath = join(contentDir, 'blog', 'post.md');
		const docPath = join(contentDir, '_docs', 'x.md');
		const nestedDocPath = join(contentDir, '_docs', 'sub', 'y.md');
		writeFileSync(postPath, '---\ntitle: Post\n---\nPost');
		writeFileSync(docPath, '---\ntitle: X\n---\nX');
		writeFileSync(nestedDocPath, '---\ntitle: Y\n---\nY');

		const store = new MutableDataStore();
		const settings = createMinimalSettings(tempDir, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});
		const watcher = Object.assign(new EventEmitter(), { add: () => {} });

		const collections = {
			docs: defineCollection({
				loader: glob({ pattern: ['**/*.md', '!_docs'], base: 'src/content' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
			watcher: watcher as any,
		});

		await contentLayer.sync();
		assert.deepEqual(
			store.values('docs').map((e) => e.id),
			['blog/post'],
		);

		watcher.emit('change', docPath);
		watcher.emit('change', nestedDocPath);
		await new Promise((resolve) => setTimeout(resolve, 100));

		assert.deepEqual(
			store.values('docs').map((e) => e.id),
			['blog/post'],
		);
	});

	it('reloads changed files matched by a bracket negation pattern', async () => {
		const tempDir = createTempDir();
		const contentDir = join(fileURLToPath(tempDir), 'src', 'content', 'authors');
		mkdirSync(contentDir, { recursive: true });
		const authorPath = join(contentDir, 'jake.yaml');
		const templatePath = join(contentDir, '_template.yaml');
		writeFileSync(authorPath, 'name: Jake');
		writeFileSync(templatePath, 'name: Template');

		const yamlEntryType = {
			extensions: ['.yaml'],
			getEntryInfo: ({ contents }: any) => ({
				data: { name: contents.split(':')[1].trim() },
				body: '',
				slug: '',
			}),
		};
		const store = new MutableDataStore();
		const settings = createMinimalSettings(tempDir, {
			dataEntryTypes: [yamlEntryType],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});
		const watcher = Object.assign(new EventEmitter(), { add: () => {} });

		const collections = {
			authors: defineCollection({
				loader: glob({ pattern: '[!_]*.yaml', base: 'src/content/authors' }),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
			watcher: watcher as any,
		});

		await contentLayer.sync();
		assert.deepEqual(
			store.values('authors').map((e) => e.id),
			['jake'],
		);

		writeFileSync(authorPath, 'name: Updated');
		watcher.emit('change', authorPath);
		watcher.emit('change', templatePath);
		await new Promise((resolve) => setTimeout(resolve, 100));

		const entries = store.values('authors');
		assert.deepEqual(
			entries.map((e) => e.id),
			['jake'],
		);
		assert.equal(entries[0].data.name, 'Updated');
	});
});

describe('Glob Loader absolute base', () => {
	function createContentDir() {
		const contentDir = createTempDir('astro-glob-base-');
		mkdirSync(new URL('./nested/', contentDir), { recursive: true });
		writeFileSync(new URL('./intro.md', contentDir), '---\ntitle: Intro\n---\nHello\n');
		writeFileSync(new URL('./nested/deep.md', contentDir), '---\ntitle: Deep\n---\nDeep\n');
		return contentDir;
	}

	async function loadIds(base: string | URL) {
		// The project root is deliberately a different directory from the content directory.
		const root = createTempDir('astro-glob-root-');
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});
		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver({
				docs: defineCollection({ loader: glob({ pattern: '**/*.md', base }) }),
			}),
		});
		await contentLayer.sync();
		return store
			.values('docs')
			.map((e) => e.id)
			.sort();
	}

	const expectedIds = ['intro', 'nested/deep'];

	it('accepts an absolute filesystem path with native separators', async () => {
		const contentDir = createContentDir();
		assert.deepEqual(await loadIds(fileURLToPath(contentDir)), expectedIds);
	});

	it('accepts an absolute filesystem path with forward slashes', async () => {
		const contentDir = createContentDir();
		const base = fileURLToPath(contentDir).replace(/\\/g, '/');
		assert.deepEqual(await loadIds(base), expectedIds);
	});

	it('accepts an absolute filesystem path without a trailing separator', async () => {
		const contentDir = createContentDir();
		const base = fileURLToPath(contentDir).replace(/[\\/]+$/, '');
		assert.deepEqual(await loadIds(base), expectedIds);
	});

	it('still accepts a file URL object and a file: URL string', async () => {
		const contentDir = createContentDir();
		assert.deepEqual(await loadIds(contentDir), expectedIds);
		assert.deepEqual(await loadIds(contentDir.href), expectedIds);
	});

	it('still resolves a relative base against the project root', async () => {
		const root = createTempDir('astro-glob-relative-');
		mkdirSync(new URL('./src/docs/', root), { recursive: true });
		writeFileSync(new URL('./src/docs/intro.md', root), '---\ntitle: Intro\n---\nHello\n');
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root, {
			contentEntryTypes: [createMarkdownEntryType()],
		});
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});
		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver({
				docs: defineCollection({ loader: glob({ pattern: '**/*.md', base: './src/docs' }) }),
			}),
		});
		await contentLayer.sync();
		assert.deepEqual(
			store.values('docs').map((e) => e.id),
			['intro'],
		);
	});
});
