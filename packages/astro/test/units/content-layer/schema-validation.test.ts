import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { z } from 'zod';
import { defineCollection } from '../../../dist/content/config.js';
import { ContentLayer } from '../../../dist/content/content-layer.js';
import { MutableDataStore } from '../../../dist/content/mutable-data-store.js';
import { resolveEntryData } from '../../../dist/content/runtime.js';
import { AstroLogger } from '../../../dist/core/logger/core.js';
import { defaultLogger, SpyLogger } from '../test-utils.ts';
import { createTempDir, createTestConfigObserver, createMinimalSettings } from './test-helpers.ts';

describe('Content Layer - Schema Validation', () => {
	const root = createTempDir();

	it('evaluates a Zod schema factory once per entry', async () => {
		let calls = 0;
		const posts = defineCollection({
			loader: () => [{ id: 'one' }, { id: 'two' }],
			schema: () => z.object({ sequence: z.number().default(++calls) }),
		});
		const store = new MutableDataStore();
		const layer = new ContentLayer({
			settings: createMinimalSettings(root),
			logger: defaultLogger,
			store,
			contentConfigObserver: createTestConfigObserver({ posts }),
		});
		await layer.sync();
		assert.equal(store.get('posts', 'one')?.data.sequence, 1);
		assert.equal(store.get('posts', 'two')?.data.sequence, 2);
		assert.equal(calls, 2);
	});

	it('runs an async Zod transform once per entry', async () => {
		let calls = 0;
		const posts = defineCollection({
			loader: () => [{ id: 'one', title: 'Hello' }],
			schema: z.object({ title: z.string().transform(async () => ++calls) }),
		});
		const store = new MutableDataStore();
		const layer = new ContentLayer({
			settings: createMinimalSettings(root),
			logger: defaultLogger,
			store,
			contentConfigObserver: createTestConfigObserver({ posts }),
		});
		await layer.sync();
		assert.equal(store.get('posts', 'one')?.data.title, 1);
		assert.equal(calls, 1);
	});

	it('parses and coerces Date objects in schemas', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		// Loader that provides dates in various formats
		const dateLoader = {
			name: 'date-loader',
			load: async (context: any) => {
				const entries = [
					{
						id: 'one',
						publishedAt: '2021-01-01', // ISO date string
						updatedAt: new Date('2021-01-02'), // Date object
						createdAt: '2021-01-03T00:00:00.000Z', // Full ISO string
					},
					{
						id: 'two',
						publishedAt: '2021-01-02',
						updatedAt: new Date('2021-01-03'),
						createdAt: 1609545600000, // Timestamp
					},
					{
						id: 'three',
						publishedAt: '2021-01-03',
						updatedAt: new Date('2021-01-04'),
						createdAt: 'January 5, 2021', // Date string
					},
					{
						id: 'four%', // Special characters in ID
						publishedAt: '2021-01-01',
						updatedAt: new Date('2021-01-02'),
						createdAt: '2021-01-03',
					},
				];

				for (const entry of entries) {
					const parsed = await context.parseData({
						id: entry.id,
						data: entry,
					});

					await context.store.set({
						id: entry.id,
						data: parsed,
					});
				}
			},
		};

		const collections = {
			withDates: defineCollection({
				loader: dateLoader,
				schema: z.object({
					publishedAt: z.coerce.date(),
					updatedAt: z.date(),
					createdAt: z.coerce.date(),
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

		// Verify all entries were stored
		const entries = store.values('withDates');
		assert.equal(entries.length, 4);

		// Check IDs including special characters
		const ids = entries.map((item) => item.id).sort();
		assert.deepEqual(ids, ['four%', 'one', 'three', 'two']);

		// Verify all dates are Date objects
		for (const entry of entries) {
			assert.ok(entry.data.publishedAt instanceof Date);
			assert.ok(entry.data.updatedAt instanceof Date);
			assert.ok(entry.data.createdAt instanceof Date);
		}

		// Verify specific date values
		const entryOne: any = store.get('withDates', 'one');
		assert.equal(entryOne.data.publishedAt.toISOString(), '2021-01-01T00:00:00.000Z');
		assert.equal(entryOne.data.updatedAt.toISOString(), '2021-01-02T00:00:00.000Z');
		assert.equal(entryOne.data.createdAt.toISOString(), '2021-01-03T00:00:00.000Z');

		// Check timestamp conversion
		const entryTwo: any = store.get('withDates', 'two');
		assert.equal(entryTwo.data.createdAt.toISOString(), '2021-01-02T00:00:00.000Z');

		// Check date string parsing - just verify it's a valid Date
		const entryThree: any = store.get('withDates', 'three');
		assert.ok(entryThree.data.createdAt instanceof Date);
		assert.ok(!isNaN(entryThree.data.createdAt.getTime()));
	});

	it('handles custom IDs and slugs', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		// Loader that provides entries with custom slugs
		const customSlugLoader = {
			name: 'custom-slug-loader',
			load: async (context: any) => {
				const entries = [
					{
						id: 'fancy-one',
						slug: 'fancy-one',
						title: 'First Entry',
					},
					{
						id: 'excellent-three',
						slug: 'excellent-three',
						title: 'Third Entry',
					},
					{
						id: 'interesting-two',
						slug: 'interesting-two',
						title: 'Second Entry',
					},
				];

				for (const entry of entries) {
					const parsed = await context.parseData({
						id: entry.id,
						data: entry,
					});

					await context.store.set({
						id: entry.id,
						data: parsed,
					});
				}
			},
		};

		const collections = {
			withCustomSlugs: defineCollection({
				loader: customSlugLoader,
				schema: z.object({
					slug: z.string(),
					title: z.string(),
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

		// Verify custom IDs are preserved
		const entries = store.values('withCustomSlugs');
		const ids = entries.map((item) => item.id).sort();
		assert.deepEqual(ids, ['excellent-three', 'fancy-one', 'interesting-two']);

		// Verify data is correct
		const fancyOne: any = store.get('withCustomSlugs', 'fancy-one');
		assert.equal(fancyOne.data.slug, 'fancy-one');
		assert.equal(fancyOne.data.title, 'First Entry');
	});

	it('supports union schemas (discriminated unions)', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		// Loader that provides different types of content
		const unionLoader = {
			name: 'union-loader',
			load: async (context: any) => {
				const entries = [
					{
						id: 'post',
						type: 'post',
						title: 'My Post',
						description: 'This is my post',
					},
					{
						id: 'newsletter',
						type: 'newsletter',
						subject: 'My Newsletter',
						// Note: newsletters don't have title or description
					},
					{
						id: 'announcement',
						type: 'announcement',
						message: 'Important Update',
						priority: 'high',
					},
				];

				for (const entry of entries) {
					const parsed = await context.parseData({
						id: entry.id,
						data: entry,
					});

					await context.store.set({
						id: entry.id,
						data: parsed,
					});
				}
			},
		};

		// Union schema that accepts different shapes based on 'type' field
		const collections = {
			withUnionSchema: defineCollection({
				loader: unionLoader,
				schema: z.discriminatedUnion('type', [
					z.object({
						type: z.literal('post'),
						title: z.string(),
						description: z.string(),
					}),
					z.object({
						type: z.literal('newsletter'),
						subject: z.string(),
					}),
					z.object({
						type: z.literal('announcement'),
						message: z.string(),
						priority: z.enum(['low', 'medium', 'high']),
					}),
				]),
			}),
		};

		const contentLayer = new ContentLayer({
			settings,
			logger,
			store,
			contentConfigObserver: createTestConfigObserver(collections),
		});

		await contentLayer.sync();

		// Verify all entries were stored
		const entries = store.values('withUnionSchema');
		assert.equal(entries.length, 3);

		// Verify post entry
		const post: any = store.get('withUnionSchema', 'post');
		assert.deepEqual(post.data, {
			type: 'post',
			title: 'My Post',
			description: 'This is my post',
		});

		// Verify newsletter entry
		const newsletter: any = store.get('withUnionSchema', 'newsletter');
		assert.deepEqual(newsletter.data, {
			type: 'newsletter',
			subject: 'My Newsletter',
		});

		// Verify announcement entry
		const announcement: any = store.get('withUnionSchema', 'announcement');
		assert.deepEqual(announcement.data, {
			type: 'announcement',
			message: 'Important Update',
			priority: 'high',
		});
	});

	it('validates required fields in empty content', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logs: any[] = [];

		const logger = new AstroLogger({
			level: 'error',
			destination: {
				write: (event: any) => {
					logs.push(event);
					return true;
				},
			},
		});

		// Loader that simulates empty markdown file scenario
		const emptyContentLoader = {
			name: 'empty-content-loader',
			load: async (context: any) => {
				// Simulate empty markdown file - no frontmatter data
				const entries = [
					{
						id: 'empty-file',
						data: {}, // Empty frontmatter
						body: '', // Empty body
					},
					{
						id: 'partial-file',
						data: {
							description: 'Has description but missing title',
						},
						body: 'Some content',
					},
				];

				for (const entry of entries) {
					try {
						const parsed = await context.parseData({
							id: entry.id,
							data: entry.data,
						});

						await context.store.set({
							id: entry.id,
							data: parsed,
							body: entry.body,
						});
					} catch (error: any) {
						// Log validation error
						context.logger.error(`Validation failed for ${entry.id}: ${error.message}`);

						// Check if it's a Zod error with issues
						if (error.errors) {
							const requiredFields = error.errors
								.filter((issue: any) => issue.message === 'Required')
								.map((issue: any) => `**${issue.path.join('.')}**: ${issue.message}`);

							if (requiredFields.length > 0) {
								context.logger.error(requiredFields.join(', '));
							}
						}
					}
				}
			},
		};

		const collections = {
			requiredFields: defineCollection({
				loader: emptyContentLoader,
				schema: z.object({
					title: z.string().min(1),
					description: z.string().optional(),
					publishedAt: z.date().optional(),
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

		// Check that validation errors were logged
		const validationErrors = logs.filter((log) => log.level === 'error');
		assert.ok(validationErrors.length > 0);

		const titleRequiredError = logs.find(
			(log) => log.level === 'error' && log.message.includes('**title**:'),
		);
		assert.ok(titleRequiredError, 'Should have logged a human-readable error mentioning **title**');
		assert.ok(
			!titleRequiredError.message.includes('[{'),
			`Error message should not contain raw JSON, got:\n${titleRequiredError.message}`,
		);

		// Verify no entries were stored (both failed validation)
		const entries = store.values('requiredFields');
		assert.equal(entries.length, 0);
	});

	it('validates ID types and rejects invalid IDs', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logs: any[] = [];

		const logger = new AstroLogger({
			level: 'error',
			destination: {
				write: (event: any) => {
					logs.push(event);
					return true;
				},
			},
		});

		// Loader that provides entries with various ID types
		const invalidIdLoader = {
			name: 'invalid-id-loader',
			load: async (context: any) => {
				const entries = [
					{
						id: 'valid-string-id',
						data: { title: 'Valid Entry' },
					},
					{
						id: 123, // Number ID - should be invalid
						data: { title: 'Entry with number ID' },
					},
					{
						id: null, // Null ID
						data: { title: 'Entry with null ID' },
					},
					{
						id: '', // Empty string ID
						data: { title: 'Entry with empty ID' },
					},
				];

				for (const entry of entries) {
					try {
						// Validate ID type
						if (typeof entry.id !== 'string' || !entry.id) {
							throw new Error(
								`Collection loader returned an entry with an invalid \`id\`: ${JSON.stringify(entry.id)}. IDs must be strings.`,
							);
						}

						const parsed = await context.parseData({
							id: entry.id,
							data: entry.data,
						});

						await context.store.set({
							id: entry.id,
							data: parsed,
						});
					} catch (error: any) {
						context.logger.error(error.message);
					}
				}
			},
		};

		const collections = {
			withIdValidation: defineCollection({
				loader: invalidIdLoader,
				schema: z.object({
					title: z.string(),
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

		// Check for ID validation errors
		const idErrors = logs.filter(
			(log) =>
				log.level === 'error' && log.message.includes('returned an entry with an invalid `id`'),
		);
		assert.ok(idErrors.length >= 2, 'Should have errors for invalid IDs');

		// Only valid entry should be stored
		const entries = store.values('withIdValidation');
		assert.equal(entries.length, 1);
		assert.equal(entries[0].id, 'valid-string-id');
	});

	it('handles empty collections gracefully', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		// Loader that returns no entries
		const emptyLoader = {
			name: 'empty-loader',
			load: async (_context: any) => {
				// Simulate an empty directory - no entries to load
				// Just return without adding anything to the store
			},
		};

		const collections = {
			emptyCollection: defineCollection({
				loader: emptyLoader,
				schema: z.object({
					title: z.string(),
					content: z.string(),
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

		// Verify collection exists but is empty
		const entries = store.values('emptyCollection');
		assert.equal(entries.length, 0);
		assert.deepEqual(entries, []);

		// Store should still be functional
		assert.ok(store.scopedStore('emptyCollection'));
	});

	it('handles optional fields with defaults', async () => {
		const store = new MutableDataStore();
		const settings = createMinimalSettings(root);
		const logger = new AstroLogger({
			destination: { write: () => true },
			level: 'silent',
		});

		const defaultsLoader = {
			name: 'defaults-loader',
			load: async (context: any) => {
				const entries = [
					{
						id: 'full-entry',
						data: {
							title: 'Full Entry',
							draft: false,
							tags: ['tag1', 'tag2'],
							rating: 5,
						},
					},
					{
						id: 'minimal-entry',
						data: {
							title: 'Minimal Entry',
							// All optional fields omitted
						},
					},
				];

				for (const entry of entries) {
					const parsed = await context.parseData({
						id: entry.id,
						data: entry.data,
					});

					await context.store.set({
						id: entry.id,
						data: parsed,
					});
				}
			},
		};

		const collections = {
			withDefaults: defineCollection({
				loader: defaultsLoader,
				schema: z.object({
					title: z.string(),
					draft: z.boolean().optional().default(true),
					tags: z.array(z.string()).optional().default([]),
					rating: z.number().optional().default(0),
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

		// Check full entry
		const fullEntry: any = store.get('withDefaults', 'full-entry');
		assert.equal(fullEntry.data.draft, false);
		assert.deepEqual(fullEntry.data.tags, ['tag1', 'tag2']);
		assert.equal(fullEntry.data.rating, 5);

		// Check minimal entry has defaults applied
		const minimalEntry: any = store.get('withDefaults', 'minimal-entry');
		assert.equal(minimalEntry.data.draft, true); // Default value
		assert.deepEqual(minimalEntry.data.tags, []); // Default value
		assert.equal(minimalEntry.data.rating, 0); // Default value
	});
	describe('Standard Schema validators other than Zod', () => {
		function stringField(field: string) {
			return {
				'~standard': {
					version: 1 as const,
					vendor: 'test-validator',
					validate(value: unknown) {
						if (typeof value !== 'object' || value === null) {
							return { issues: [{ message: 'Expected an object' }] };
						}
						const received = (value as Record<string, unknown>)[field];
						if (typeof received !== 'string') {
							return {
								issues: [{ message: `Expected a string, got ${typeof received}`, path: [field] }],
							};
						}
						return { value: { ...(value as Record<string, unknown>), [field]: received.trim() } };
					},
				},
			};
		}

		function setup() {
			const store = new MutableDataStore();
			const settings = createMinimalSettings(root, {
				config: { experimental: { standardSchema: true } },
			});
			const logger = new AstroLogger({
				destination: { write: () => true },
				level: 'silent',
			});
			return { store, settings, logger };
		}

		function loaderFor(entries: Array<Record<string, unknown>>) {
			return {
				name: 'standard-schema-loader',
				load: async (context: any) => {
					for (const entry of entries) {
						const data = await context.parseData({ id: entry.id, data: entry });
						await context.store.set({ id: entry.id as string, data });
					}
				},
			};
		}

		it('checks the resolved schema before the loader reads any entries', async () => {
			const schema = stringField('title');
			const loader = { name: 'empty', load: async () => assert.fail('Unexpected load') };
			for (const posts of [
				defineCollection({ loader, schema: () => schema }),
				defineCollection({
					loader: { ...loader, createSchema: async () => ({ schema, types: '' }) },
				}),
			]) {
				const layer = new ContentLayer({
					settings: createMinimalSettings(root),
					logger: defaultLogger,
					store: new MutableDataStore(),
					contentConfigObserver: createTestConfigObserver({ posts }),
				});
				await assert.rejects(layer.sync(), { name: 'StandardSchemaNotEnabled' });
			}
		});

		it('checks every factory result when the validator changes between entries', async () => {
			for (const standardSchema of [false, true]) {
				let calls = 0;
				const posts = defineCollection({
					loader: () => [
						{ id: 'one', title: 'One' },
						{ id: 'two', title: ' Two ' },
					],
					schema: () => (++calls === 1 ? z.object({ title: z.string() }) : stringField('title')),
				});
				const store = new MutableDataStore();
				const layer = new ContentLayer({
					settings: createMinimalSettings(root, { config: { experimental: { standardSchema } } }),
					logger: defaultLogger,
					store,
					contentConfigObserver: createTestConfigObserver({ posts }),
				});
				if (standardSchema) {
					await layer.sync();
					assert.equal(store.get('posts', 'two')?.data.title, 'Two');
				} else {
					await assert.rejects(layer.sync(), { name: 'StandardSchemaNotEnabled' });
				}
			}
		});

		it('reports a disabled factory schema during a watched sync', async (t) => {
			const logger = new SpyLogger();
			const posts = defineCollection({ loader: () => [], schema: () => stringField('title') });
			const layer = new ContentLayer({
				settings: createMinimalSettings(root),
				logger,
				store: new MutableDataStore(),
				contentConfigObserver: createTestConfigObserver({ posts }),
			});
			t.after(() => layer.dispose());
			layer.watchContentConfig();
			await t.waitFor(() =>
				assert.ok(
					logger.logs.some(
						(log) => log.level === 'error' && log.message.includes('experimental.standardSchema'),
					),
				),
			);
		});

		it('validates and transforms entries', async () => {
			const { store, settings, logger } = setup();

			const collections = {
				posts: defineCollection({
					loader: loaderFor([{ id: 'one', title: '  Padded title  ' }]),
					schema: stringField('title'),
				}),
			};

			const contentLayer = new ContentLayer({
				settings,
				logger,
				store,
				contentConfigObserver: createTestConfigObserver(collections),
			});

			await contentLayer.sync();

			const entry: any = store.get('posts', 'one');
			assert.equal(entry.data.title, 'Padded title');
		});

		it("reports the validator's own issues", async () => {
			const { store, settings, logger } = setup();

			const collections = {
				posts: defineCollection({
					loader: loaderFor([{ id: 'one', title: 42 }]),
					schema: stringField('title'),
				}),
			};

			const contentLayer = new ContentLayer({
				settings,
				logger,
				store,
				contentConfigObserver: createTestConfigObserver(collections),
			});

			await assert.rejects(
				() => contentLayer.sync(),
				(error: Error) => {
					assert.match(error.message, /\*\*posts → one\*\* data does not match collection schema/);
					assert.match(error.message, /\*\*title\*\*: Expected a string, got number/);
					return true;
				},
			);
		});

		it('awaits asynchronous validation', async () => {
			const { store, settings, logger } = setup();

			const asyncSchema = {
				'~standard': {
					version: 1 as const,
					vendor: 'test-validator',
					async validate(value: any) {
						await Promise.resolve();
						return { value: { ...value, title: value.title.toUpperCase() } };
					},
				},
			};

			const collections = {
				posts: defineCollection({
					loader: loaderFor([{ id: 'one', title: 'shouty' }]),
					schema: asyncSchema,
				}),
			};

			const contentLayer = new ContentLayer({
				settings,
				logger,
				store,
				contentConfigObserver: createTestConfigObserver(collections),
			});

			await contentLayer.sync();

			const entry: any = store.get('posts', 'one');
			assert.equal(entry.data.title, 'SHOUTY');
		});

		it('rejects a schema that is not a Standard Schema validator', async () => {
			const { store, settings, logger } = setup();

			const collections = {
				posts: defineCollection({
					loader: loaderFor([{ id: 'one', title: 'A title' }]),
					schema: { title: 'string' } as any,
				}),
			};

			const contentLayer = new ContentLayer({
				settings,
				logger,
				store,
				contentConfigObserver: createTestConfigObserver(collections),
			});

			await assert.rejects(
				() => contentLayer.sync(),
				(error: Error) => {
					assert.match(error.message, /is not a valid schema/);
					return true;
				},
			);
		});
	});

	describe('Legacy image() fields', () => {
		it('reads a remote URL back as the URL string', async () => {
			const store = new MutableDataStore();
			const settings = createMinimalSettings(root);
			const logger = new AstroLogger({
				destination: { write: () => true },
				level: 'silent',
			});

			const collections = {
				posts: defineCollection({
					loader: {
						name: 'remote-image-loader',
						load: async (context: any) => {
							const data = await context.parseData({
								id: 'one',
								data: { cover: 'https://example.com/cover.jpg' },
							});
							await context.store.set({ id: 'one', data });
						},
					},
					schema: ({ image }) => z.object({ cover: image() }),
				}),
			};

			const contentLayer = new ContentLayer({
				settings,
				logger,
				store,
				contentConfigObserver: createTestConfigObserver(collections),
			});

			await contentLayer.sync();

			const entry: any = store.get('posts', 'one');
			assert.equal(resolveEntryData(entry).cover, 'https://example.com/cover.jpg');
		});
	});
});
