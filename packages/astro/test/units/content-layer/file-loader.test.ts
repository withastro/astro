import { strict as assert } from 'node:assert';
import { EventEmitter } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { file } from '../../../dist/content/loaders/file.js';
import { defineCollection } from '../../../dist/content/config.js';
import { ContentLayer } from '../../../dist/content/content-layer.js';
import { MutableDataStore } from '../../../dist/content/mutable-data-store.js';
import { AstroLogger } from '../../../dist/core/logger/core.js';
import { createTempDir, createTestConfigObserver, createMinimalSettings } from './test-helpers.ts';

describe('File Loader', () => {
	const root = new URL('../../fixtures/content-layer/', import.meta.url);

	it('loads entries from JSON file', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			dogs: defineCollection({
				loader: file('src/data/dogs.json'),
				schema: z.object({
					breed: z.string(),
					id: z.string(),
					size: z.string(),
					origin: z.string(),
					lifespan: z.string(),
					temperament: z.array(z.string()),
				}),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		// Check that entries were loaded
		const entries = store.values('dogs');
		assert.equal(entries.length, 25);

		// Check a specific entry
		const beagle = entries.find((e) => e.id === 'beagle');
		assert.ok(beagle);
		assert.equal(beagle.data.breed, 'Beagle');
		assert.deepEqual(beagle.data.temperament, ['Friendly', 'Curious', 'Merry']);
		assert.equal(beagle.filePath, 'src/data/dogs.json');
	});

	it('loads entries from YAML file', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			fish: defineCollection({
				loader: file('src/data/fish.yaml'),
				schema: z.object({
					name: z.string(),
					breed: z.string(),
					age: z.number(),
				}),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('fish');
		assert.equal(entries.length, 10);

		const nemo = entries.find((e) => e.id === 'nemo');
		assert.ok(nemo);
		assert.equal(nemo.data.name, 'Nemo');
		assert.equal(nemo.data.breed, 'Clownfish');
		assert.equal(nemo.data.age, 3);
	});

	it('loads entries from TOML file', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			songs: defineCollection({
				loader: file('src/data/songs.toml'),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('songs');
		assert.equal(entries.length, 8);

		// Songs have 'name' and 'artists' fields
		const crown = entries.find((e) => e.id === 'crown');
		assert.ok(crown);
		assert.equal(crown.data.name, 'Crown');
	});

	it('loads entries from CSV file with custom parser', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			plants: defineCollection({
				loader: file('src/data/plants.csv', {
					parser: (text) => {
						const [headers, ...rows] = text.trim().split('\n');
						return rows.map((row) =>
							Object.fromEntries(headers.split(',').map((h, i) => [h, row.split(',')[i]])),
						);
					},
				}),
				schema: z.object({
					id: z.string(),
					common_name: z.string(),
					scientific_name: z.string(),
					color: z.string(),
				}),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('plants');
		assert.equal(entries.length, 10);

		const rose = entries.find((e) => e.id === 'rose');
		assert.ok(rose);
		assert.equal(rose.data.common_name, 'Rose');
		assert.equal(rose.data.scientific_name, 'Rosa');
		assert.equal(rose.data.color, 'Red');
	});

	it('loads nested JSON with custom parser', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			birds: defineCollection({
				loader: file('src/data/birds.json', {
					parser: (text) => JSON.parse(text).birds,
				}),
				schema: z.object({
					id: z.string(),
					name: z.string(),
					breed: z.string(),
					age: z.number(),
				}),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('birds');
		assert.equal(entries.length, 5);

		const bluejay = entries.find((e) => e.id === 'bluejay');
		assert.ok(bluejay);
		assert.equal(bluejay.data.name, 'Blue Jay');
		assert.equal(bluejay.data.breed, 'Cyanocitta cristata');
		assert.equal(bluejay.data.age, 3);
	});

	it('uses async parser', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			birdsAsync: defineCollection({
				loader: file('src/data/birds.json', {
					parser: async (text) => {
						// Simulate async work
						await new Promise((resolve) => setTimeout(resolve, 10));
						return JSON.parse(text).birds;
					},
				}),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		const entries = store.values('birdsAsync');
		assert.equal(entries.length, 5);
	});

	it('warns on duplicate IDs', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);

		// Create a custom logger to capture warnings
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
			dogsWithDupes: defineCollection({
				loader: file('src/data/dogs.json', {
					parser: () => [
						{ id: 'beagle', breed: 'Beagle 1' },
						{ id: 'beagle', breed: 'Beagle 2' },
					],
				}),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		// Check that a warning was logged
		assert.ok(warnings.some((w) => w.includes('beagle')));

		// Check that the last entry won
		const entries = store.values('dogsWithDupes');
		assert.equal(entries.length, 1);
		assert.equal(entries[0].data.breed, 'Beagle 2');
	});

	it('throws on duplicate IDs when prerenderConflictBehavior is error', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root, {
			config: { prerenderConflictBehavior: 'error' },
		});

		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'info',
		});

		const collections = {
			dogsWithDupes: defineCollection({
				loader: file('src/data/dogs.json', {
					parser: () => [
						{ id: 'beagle', breed: 'Beagle 1' },
						{ id: 'beagle', breed: 'Beagle 2' },
					],
				}),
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
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root, {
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
			dogsWithDupes: defineCollection({
				loader: file('src/data/dogs.json', {
					parser: () => [
						{ id: 'beagle', breed: 'Beagle 1' },
						{ id: 'beagle', breed: 'Beagle 2' },
					],
				}),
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
		assert.ok(!warnings.some((w) => w.includes('beagle')));
	});

	it('rejects sync when the data file cannot be parsed', async () => {
		const tempDir = createTempDir();
		mkdirSync(new URL('./src/data/', tempDir), { recursive: true });
		writeFileSync(new URL('./src/data/authors.json', tempDir), '[{ "id": "ada", "name": "Ada" },]');

		const store = new MutableDataStore();
		const settings = createMinimalSettings(tempDir);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const collections = {
			authors: defineCollection({ loader: file('src/data/authors.json') }),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await assert.rejects(() => contentLayer.sync(), { name: 'SyntaxError' });
	});

	it('keeps the last loaded entries when a changed data file cannot be parsed', async () => {
		const tempDir = createTempDir();
		const dataDir = join(fileURLToPath(tempDir), 'src', 'data');
		mkdirSync(dataDir, { recursive: true });
		const dataPath = join(dataDir, 'authors.json');
		writeFileSync(dataPath, '[{ "id": "ada", "name": "Ada" }]');

		const store = new MutableDataStore();
		const settings = createMinimalSettings(tempDir);
		const errors: string[] = [];
		const logger = new AstroLogger({
			destination: {
				write: (msg: any) => {
					if (msg.level === 'error') errors.push(msg.message);
					return true;
				},
			},
			level: 'info',
		});
		const watcher = Object.assign(new EventEmitter(), { add: () => {} });

		const collections = {
			authors: defineCollection({ loader: file('src/data/authors.json') }),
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
			['ada'],
		);

		writeFileSync(dataPath, '[{ "id": "ada", "name": "Ada" },]');
		watcher.emit('change', dataPath);
		await new Promise((resolve) => setTimeout(resolve, 100));

		assert.deepEqual(
			store.values('authors').map((e) => e.id),
			['ada'],
		);
		assert.ok(errors.some((e) => e.includes('Failed to reload src/data/authors.json')));
	});
});

describe('File Loader absolute path', () => {
	async function loadIds(fileName: string, root: URL) {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const errors: string[] = [];
		const logger = new AstroLogger({
			destination: {
				write: (event: any) => {
					if (event.level === 'error') errors.push(event.message);
					return true;
				},
			},
			level: 'error',
		});
		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver({
				authors: defineCollection({ loader: file(fileName) }),
			}),
		});
		await contentLayer.sync();
		return {
			ids: store
				.values('authors')
				.map((e) => e.id)
				.sort(),
			errors,
		};
	}

	function createDataFile() {
		const dataDir = createTempDir('astro-file-abs-');
		const dataUrl = new URL('./authors.json', dataDir);
		writeFileSync(dataUrl, '[{ "id": "ada" }, { "id": "grace" }]');
		return fileURLToPath(dataUrl);
	}

	it('accepts an absolute filesystem path with native separators', async () => {
		const result = await loadIds(createDataFile(), createTempDir('astro-file-root-'));
		assert.deepEqual(result.errors, []);
		assert.deepEqual(result.ids, ['ada', 'grace']);
	});

	it('accepts an absolute filesystem path with forward slashes', async () => {
		const result = await loadIds(
			createDataFile().replace(/\\/g, '/'),
			createTempDir('astro-file-root-'),
		);
		assert.deepEqual(result.errors, []);
		assert.deepEqual(result.ids, ['ada', 'grace']);
	});

	it('still accepts a file: URL string', async () => {
		const result = await loadIds(
			pathToFileURL(createDataFile()).href,
			createTempDir('astro-file-root-'),
		);
		assert.deepEqual(result.errors, []);
		assert.deepEqual(result.ids, ['ada', 'grace']);
	});

	it('still resolves a relative path against the project root', async () => {
		const root = createTempDir('astro-file-relative-');
		mkdirSync(new URL('./src/data/', root), { recursive: true });
		writeFileSync(new URL('./src/data/authors.json', root), '[{ "id": "ada" }]');
		const result = await loadIds('src/data/authors.json', root);
		assert.deepEqual(result.errors, []);
		assert.deepEqual(result.ids, ['ada']);
	});
});
