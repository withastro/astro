import { describe, it } from 'node:test';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { expectTypeOf } from 'expect-type';
import { defineCollection, defineLiveCollection, type SchemaContext } from 'astro/content/config';
import type { InferCollectionData, InferData, InferLiveData } from 'astro/content/config';
import type { LiveLoader, Loader } from 'astro/loaders';
import { z } from 'astro/zod';
import type { BaseSchema } from 'astro:content';

declare const zodLoader: Loader<{ library: 'docs' }>;
declare const base: BaseSchema;
declare const standard: StandardSchemaV1<unknown, { title: string }>;

describe('Loader schema compatibility', () => {
	it('keeps the Zod 4 default for integrations that read schemas', async () => {
		z.core.safeParse(base, {});
		if ('schema' in zodLoader && zodLoader.schema) z.core.safeParse(zodLoader.schema, {});
		if ('createSchema' in zodLoader && zodLoader.createSchema) {
			z.core.safeParse((await zodLoader.createSchema()).schema, {});
		}
	});

	it('accepts Standard Schema loaders and preserves descriptor and output types', () => {
		const common = {
			name: 'docs',
			load: async () => {},
			descriptors: { library: 'docs' } as const,
		};
		type DocsLoader = Loader<{ library: 'docs' }, StandardSchemaV1>;
		const docs = defineCollection({ loader: { ...common, schema: standard } satisfies DocsLoader });
		const dynamic: DocsLoader = {
			...common,
			createSchema: async () => ({
				schema: standard,
				types: 'export type Entry = { title: string }',
			}),
		};
		defineCollection({ loader: dynamic });
		expectTypeOf(docs.loader.descriptors.library).toEqualTypeOf<'docs'>();
		expectTypeOf<InferData<{ collections: { docs: typeof docs } }>['docs']>().toEqualTypeOf<{
			title: string;
		}>();
	});
});

const schema = z.object({ title: z.string() });

const withSchema = defineCollection({
	loader: async () => [{ id: '1' }],
	schema,
});

const withSchemaFactory = defineCollection({
	loader: async () => [{ id: '1' }],
	schema: (_context: SchemaContext) => z.object({ fromFactory: z.literal(true) }),
});

const withLoaderSchema = defineCollection({
	loader: {
		name: 'loader-with-schema',
		load: async () => {},
		schema: z.object({ headline: z.string() }),
	} satisfies Loader,
});

const schemaless = defineCollection({
	loader: async () => [{ id: '1' }],
});

const legacy = defineCollection({ schema });

const dynamic = defineCollection({
	loader: {
		name: 'loader-with-created-schema',
		load: async () => {},
		createSchema: async () => ({ schema, types: 'export interface Entry {}' }),
	} satisfies Loader,
});

type ContentConfig = {
	collections: {
		withSchema: typeof withSchema;
		withSchemaFactory: typeof withSchemaFactory;
		withLoaderSchema: typeof withLoaderSchema;
		schemaless: typeof schemaless;
		legacy: typeof legacy;
		dynamic: typeof dynamic;
	};
};

describe('InferData()', () => {
	it('accepts explicit schema and loader type arguments', () => {
		const loader = async () => [{ id: '1' }];
		const posts = defineCollection<typeof schema>({ schema, loader });
		const news = defineCollection<typeof schema, typeof loader>({ schema, loader });
		type Data = InferData<{ collections: { posts: typeof posts; news: typeof news } }>;
		expectTypeOf<Data['posts']>().toEqualTypeOf<{ title: string }>();
		expectTypeOf<Data['news']>().toEqualTypeOf<{ title: string }>();
	});

	it('infers a collection from its own schema', () => {
		expectTypeOf<InferData<ContentConfig>['withSchema']>().toEqualTypeOf<{ title: string }>();
		expectTypeOf<InferData<ContentConfig>['legacy']>().toEqualTypeOf<{ title: string }>();
	});

	it('infers a collection from a schema factory', () => {
		expectTypeOf<InferData<ContentConfig>['withSchemaFactory']>().toEqualTypeOf<{
			fromFactory: true;
		}>();
	});

	it('infers the validated output of callable collection and loader schemas', () => {
		type CallableSchema = typeof schema & (() => never);
		type Config = {
			collections: {
				direct: { schema: CallableSchema };
				fromLoader: { loader: { schema: CallableSchema } };
			};
		};
		expectTypeOf<InferData<Config>['direct']>().toEqualTypeOf<{ title: string }>();
		expectTypeOf<InferData<Config>['fromLoader']>().toEqualTypeOf<{ title: string }>();
	});

	it("infers a collection from its loader's schema", () => {
		expectTypeOf<InferData<ContentConfig>['withLoaderSchema']>().toEqualTypeOf<{
			headline: string;
		}>();
	});

	it('falls back to `any` for a collection with no schema at all', () => {
		expectTypeOf<InferData<ContentConfig>['schemaless']>().toBeAny();
	});

	it('falls back to `any` for a loader that builds its schema while loading', () => {
		expectTypeOf<InferData<ContentConfig>['dynamic']>().toBeAny();
	});

	it('is empty for a config that exports no collections', () => {
		expectTypeOf<keyof InferData<{ somethingElse: true }>>().toBeNever();
	});
});

interface Product {
	name: string;
	price: number;
}
class ProductError extends Error {}

const products = defineLiveCollection({
	loader: {} as LiveLoader<Product, { sku: string }, { tag: string }, ProductError>,
});

const overridden = defineLiveCollection({
	loader: {} as LiveLoader<Product>,
	schema: z.object({ name: z.string() }),
});

type LiveConfig = { collections: { products: typeof products; overridden: typeof overridden } };

describe('InferCollectionData()', () => {
	it('infers one collection at a time, the way `astro sync` writes it', () => {
		expectTypeOf<InferCollectionData<ContentConfig, 'withSchema'>>().toEqualTypeOf<{
			title: string;
		}>();
		expectTypeOf<InferCollectionData<ContentConfig, 'withLoaderSchema'>>().toEqualTypeOf<{
			headline: string;
		}>();
		expectTypeOf<InferCollectionData<ContentConfig, 'schemaless'>>().toBeAny();
		expectTypeOf<InferCollectionData<ContentConfig, 'dynamic'>>().toBeAny();
	});

	it('falls back to `any` for a collection the config does not declare', () => {
		expectTypeOf<InferCollectionData<ContentConfig, 'nope'>>().toBeAny();
		expectTypeOf<InferCollectionData<never, 'withSchema'>>().toBeAny();
	});
});

describe('InferLiveData()', () => {
	it('infers data, filters and errors from the live loader', () => {
		expectTypeOf<InferLiveData<LiveConfig>['products']['data']>().toEqualTypeOf<Product>();
		expectTypeOf<InferLiveData<LiveConfig>['products']['entryFilter']>().toEqualTypeOf<{
			sku: string;
		}>();
		expectTypeOf<InferLiveData<LiveConfig>['products']['collectionFilter']>().toEqualTypeOf<{
			tag: string;
		}>();
		expectTypeOf<InferLiveData<LiveConfig>['products']['error']>().toEqualTypeOf<ProductError>();
	});

	it('prefers the collection schema over the data the loader returns', () => {
		expectTypeOf<InferLiveData<LiveConfig>['overridden']['data']>().toEqualTypeOf<{
			name: string;
		}>();
	});
});
