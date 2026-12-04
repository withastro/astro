import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { removeDir } from '@astrojs/internal-helpers/fs';
import { type Fixture, loadFixture } from './test-utils.ts';

describe('Content Collections - data collections', () => {
	let fixture: Fixture;
	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/data-collections-schema/',
			outDir: './dist/data-collections-schema/',
		});
		await removeDir(new URL('./fixtures/data-collections-schema/.astro', import.meta.url));
	});

	describe('Translations Collection', () => {
		before(async () => {
			await fixture.build({});
		});

		it('Generates schema file', async () => {
			const schemaExists = await fixture.pathExists('../../.astro/collections/i18n.schema.json');
			assert.equal(schemaExists, true);
		});

		it('Generates schema file when the schema is a function', async () => {
			const schemaExists = await fixture.pathExists('../../.astro/collections/func.schema.json');
			assert.equal(schemaExists, true);
		});

		it('Generates the same JSON Schema for a callable validator', async () => {
			const readSchema = async (name: string) =>
				JSON.parse(await fixture.readFile(`../../.astro/collections/${name}.schema.json`));
			assert.deepEqual(await readSchema('callable'), await readSchema('i18n'));
		});

		it('Generates valid schema file', async () => {
			const rawJson = await fixture.readFile('../../.astro/collections/i18n.schema.json');
			assert.deepEqual(
				JSON.stringify({
					$schema: 'https://json-schema.org/draft/2020-12/schema',
					type: 'object',
					properties: {
						homepage: {
							type: 'object',
							properties: {
								greeting: {
									type: 'string',
								},
								preamble: {
									type: 'string',
								},
							},
							required: ['greeting', 'preamble'],
						},
						$schema: {
							type: 'string',
						},
					},
					required: ['homepage'],
					title: 'Translations',
					description: 'Translation strings for the site',
				}),
				JSON.stringify(JSON.parse(rawJson)),
			);
		});

		for (const vendor of ['valibot', 'arktype']) {
			it(`generates date and unrepresentable fields with ${vendor}`, async () => {
				const schema = JSON.parse(
					await fixture.readFile(`../../.astro/collections/${vendor}.schema.json`),
				);
				assert.deepEqual(schema.properties.created, { type: 'string', format: 'date-time' });
				assert.deepEqual(schema.properties.token, {});
			});
		}

		it('Preserves .meta() definitions in the generated JSON schema', async () => {
			const schema = JSON.parse(
				await fixture.readFile('../../.astro/collections/i18n.schema.json'),
			);
			assert.equal(schema.title, 'Translations');
			assert.equal(schema.description, 'Translation strings for the site');
		});

		it('Generates schema file when the schema uses the image function', async () => {
			const schemaExists = await fixture.pathExists('../../.astro/collections/image.schema.json');
			assert.equal(schemaExists, true);
		});

		it('Generates valid schema file for an image', async () => {
			const rawJson = await fixture.readFile('../../.astro/collections/image.schema.json');
			assert.deepEqual(
				JSON.stringify({
					$schema: 'https://json-schema.org/draft/2020-12/schema',
					type: 'object',
					properties: {
						homepage: {
							type: 'object',
							properties: {
								greeting: {
									type: 'string',
								},
								preamble: {
									type: 'string',
								},
								image: {
									type: 'string',
								},
							},
							required: ['greeting', 'preamble', 'image'],
						},
						$schema: {
							type: 'string',
						},
					},
					required: ['homepage'],
				}),
				JSON.stringify(JSON.parse(rawJson)),
			);
		});
	});

	it('removes the previous JSON schema when the validator no longer provides one', async () => {
		const root = fileURLToPath(fixture.config.root);
		const schemaPath = '../../.astro/collections/callable.schema.json';
		await fixture.sync({ root });
		assert.equal(await fixture.pathExists(schemaPath), true);
		const restore = await fixture.editFile('src/content.config.ts', (source) =>
			source.replace(
				"'~standard': i18n.schema['~standard']",
				"'~standard': { ...i18n.schema['~standard'], jsonSchema: undefined }",
			),
		);
		try {
			await fixture.sync({ root, experimental: { contentIntellisense: true } });
			assert.equal(await fixture.pathExists(schemaPath), false);
			const manifest = JSON.parse(
				await fixture.readFile('../../.astro/collections/collections.json'),
			);
			assert.deepEqual(
				manifest.collections.find(({ name }: { name: string }) => name === 'callable'),
				{
					name: 'callable',
					hasSchema: false,
				},
			);
			assert.equal(await fixture.pathExists('../../.astro/collections/i18n.schema.json'), true);
		} finally {
			restore();
		}
	});
});
