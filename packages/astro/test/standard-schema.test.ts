import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'devalue';
import { loadFixture } from './test-utils.ts';
import { createFixture } from './units/test-utils.ts';

function createProject(files: Record<string, string>) {
	return createFixture({
		'node_modules/astro': ({ symlink }) => symlink(fileURLToPath(new URL('../', import.meta.url))),
		'src/pages/index.astro': 'Hello',
		...files,
	});
}

const validator = `const schema = Object.assign(() => { throw new Error('Called as a factory'); }, {
	'~standard': {
		version: 1,
		vendor: 'test',
		validate: (value) => ({ value: { title: value.title.trim() } }),
		jsonSchema: { input: () => ({ type: 'object', properties: { title: { type: 'string' } } }) },
	},
});`;

describe('experimental.standardSchema', () => {
	it('requires the flag for field helpers even with a Zod 4 schema', async (t) => {
		const project = await createProject({
			'src/content.config.ts': `
				import { defineCollection } from 'astro:content';
				import { experimental_image, experimental_reference } from 'astro/content/fields';
				import { z } from 'astro/zod';
				export const collections = {
					posts: defineCollection({
						loader: async () => [],
						schema: z.object({
							cover: z.string().transform(experimental_image),
							author: z.string().transform((id) => experimental_reference('authors', id)),
						}),
					}),
				};
			`,
		});
		t.after(() => project.rm());
		const root = project.path;
		const fixture = await loadFixture({ root, outDir: './dist/schema-fields/' });
		const error = /astro\/content\/fields.*experimental\.standardSchema/;
		await assert.rejects(fixture.sync({ root }), error);
		await fixture.sync({ root, experimental: { standardSchema: true } });
		await assert.rejects(fixture.sync({ root, experimental: { standardSchema: false } }), error);
	});

	for (const [source, config] of Object.entries({
		collection: 'loader, schema',
		factory: 'loader, schema: () => schema',
		loader: 'loader: { ...loader, schema }',
		createSchema: `loader: { ...loader, createSchema: async () => ({ schema, types: 'export type Entry = { title: string }' }) }`,
	})) {
		it(`checks ${source} before generating editor files for an empty collection`, async (t) => {
			const project = await createProject({
				'src/content.config.ts': `
					import { defineCollection } from 'astro:content';
					${validator}
					const loader = { name: 'empty', load: async () => {} };
					export const collections = { posts: defineCollection({ ${config} }) };
				`,
			});
			t.after(() => project.rm());
			const root = project.path;
			const fixture = await loadFixture({ root, outDir: `./dist/schema-${source}/` });
			const error = {
				name: 'StandardSchemaNotEnabled',
				message: /`posts` collection uses test.*experimental\.standardSchema.*Zod 4/,
			};
			const path = '../../.astro/collections/posts.schema.json';
			await assert.rejects(fixture.sync({ root }), error);
			assert.equal(await fixture.pathExists(path), false);
			await fixture.sync({ root, experimental: { standardSchema: true } });
			assert.equal(await fixture.pathExists(path), true);
			await assert.rejects(fixture.sync({ root, experimental: { standardSchema: false } }), error);
		});
	}

	it('uses collection overrides without checking or creating the loader schema', async (t) => {
		const project = await createProject({
			'src/content.config.ts': `
				import { defineCollection } from 'astro:content';
				import { z } from 'astro/zod';
				${validator}
				const loader = { name: 'empty', load: async () => {} };
				export const collections = {
					posts: defineCollection({ loader: { ...loader, schema }, schema: z.object({}) }),
					authors: defineCollection({
						loader: { ...loader, createSchema() { throw new Error('Overridden'); } },
						schema: () => z.object({}),
					}),
				};
			`,
		});
		t.after(() => project.rm());
		const fixture = await loadFixture({ root: project.path, outDir: './dist/schema-overrides/' });
		await fixture.build();
	});

	it('checks live schemas when loading astro:content, before querying the loader', async (t) => {
		const project = await createProject({
			'src/live.config.ts': `
				import { defineLiveCollection } from 'astro:content';
				${validator}
				export const collections = { posts: defineLiveCollection({
					schema,
					loader: {
						name: 'live',
						loadCollection: async () => ({ entries: [] }),
						loadEntry: async () => ({ id: 'one', data: { title: ' Hello ' } }),
					},
				}) };
			`,
			'src/pages/index.astro': `---
				import { getLiveEntry } from 'astro:content';
				const { entry } = await getLiveEntry('posts', 'one');
				---
				<p>{entry.data.title}</p>`,
		});
		t.after(() => project.rm());
		const fixture = await loadFixture({ root: project.path, outDir: './dist/schema-live/' });
		await fixture.sync({ root: project.path });
		await assert.rejects(
			fixture.build({ outDir: './dist/schema-live-disabled/' }),
			/`posts` collection uses test.*experimental\.standardSchema/,
		);
		await fixture.build({ experimental: { standardSchema: true } });
		assert.match(await fixture.readFile('/index.html'), /<p>Hello<\/p>/);
	});

	it('passes the flag to lazily loaded JSON actions', async (t) => {
		const project = await createProject({
			'src/actions/index.ts': `
				import { defineAction } from 'astro:actions';
				${validator}
				export const server = { title: defineAction({ input: schema, handler: (data) => data.title }) };
			`,
			'src/pages/index.astro': '---\nexport const prerender = false;\n---\nHello',
		});
		t.after(() => project.rm());
		const fixture = await loadFixture({ root: project.path, outDir: './dist/schema-actions/' });
		const server = await fixture.startDevServer({ experimental: { standardSchema: true } });
		assert.ok(server);
		t.after(() => server.stop());
		const response = await fixture.fetch('/_actions/title', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ title: ' Hello ' }),
		});
		assert.equal(response.status, 200);
		assert.equal(parse(await response.text()), 'Hello');
	});
});
