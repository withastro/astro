import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type * as zCore from 'zod/v4/core';
import type * as z from 'zod/v4';
import {
	AstroError,
	AstroErrorData,
	AstroUserError,
} from '@astrojs/runtime/_internal/core/errors/index.js';
import { isSchemaFactory, isStandardSchema } from '../core/errors/standard-schema.js';
import { CONTENT_LAYER_TYPE, LIVE_CONTENT_TYPE } from './consts.js';
import type { LiveLoader, Loader } from './loaders/types.js';
import type { CollectionDescriptors } from './metadata.js';
import type { CollectionStorageDescriptor } from './storage.js';

function getImporterFilename() {
	// Find the first line in the stack trace that doesn't include 'defineCollection' or 'getImporterFilename'
	const stackLine = new Error().stack
		?.split('\n')
		.find(
			(line) =>
				!line.includes('defineCollection') &&
				!line.includes('defineLiveCollection') &&
				!line.includes('getImporterFilename') &&
				!line.startsWith('Error'),
		);
	if (!stackLine) {
		return undefined;
	}
	// Extract the relative path from the stack line
	const match = /\/((?:src|chunks)\/.*?):\d+:\d+/.exec(stackLine);

	return match?.[1] ?? undefined;
}

// This needs to be in sync with ImageMetadata
type ImageFunction = () => z.ZodObject<{
	src: zCore.$ZodString;
	width: zCore.$ZodNumber;
	height: zCore.$ZodNumber;
	format: zCore.$ZodUnion<
		[
			zCore.$ZodLiteral<'png'>,
			zCore.$ZodLiteral<'jpg'>,
			zCore.$ZodLiteral<'jpeg'>,
			zCore.$ZodLiteral<'tiff'>,
			zCore.$ZodLiteral<'webp'>,
			zCore.$ZodLiteral<'gif'>,
			zCore.$ZodLiteral<'svg'>,
			zCore.$ZodLiteral<'avif'>,
			zCore.$ZodLiteral<'apng'>,
		]
	>;
}>;

export interface DataEntry {
	id: string;
	data: Record<string, unknown>;
	filePath?: string;
	body?: string;
}

export interface DataStore {
	get: (key: string) => DataEntry;
	entries: () => Array<[id: string, DataEntry]>;
	set: (key: string, data: Record<string, unknown>, body?: string, filePath?: string) => void;
	values: () => Array<DataEntry>;
	keys: () => Array<string>;
	delete: (key: string) => void;
	clear: () => void;
	has: (key: string) => boolean;
}

export interface MetaStore {
	get: (key: string) => string | undefined;
	set: (key: string, value: string) => void;
	delete: (key: string) => void;
	has: (key: string) => boolean;
}

/**
 * A [Standard Schema](https://standardschema.dev/) validator for collection entries.
 * The schema's output determines the type of `entry.data`.
 */
export type BaseSchema = StandardSchemaV1;

/**
 * A schema that can additionally describe itself as JSON Schema, per
 * https://standardschema.dev/json-schema. Astro uses this to generate the `.schema.json`
 * files that give data collections autocompletion and validation in editors.
 *
 * This is a capability, not a requirement: a collection schema is only ever typed as
 * `BaseSchema`, and the extra methods are detected at runtime. Validators that do not
 * implement the JSON Schema spec still work; only the generated JSON Schema is skipped.
 */
export type JSONSchemaCapableSchema = StandardSchemaV1 & StandardJSONSchemaV1;

/** The type an entry has once it has been validated by `S`. */
export type InferSchemaOutput<S> = S extends StandardSchemaV1
	? StandardSchemaV1.InferOutput<S>
	: never;

export type { ImageFunction };

/** @deprecated Pass the schema directly to `defineCollection()` and import `image` from `astro/content/fields`. This type will be removed in Astro 8. */
export interface SchemaContext {
	/**
	 * @deprecated Import `image` from `astro/content/fields` and call it with the image
	 * path in a schema transform. The context helper will be removed in Astro 8.
	 * Local image metadata is available after validation:
	 *
	 * ```js
	 * schema: z.object({
	 *   cover: z.string().transform((src) => image(src)),
	 * })
	 * ```
	 */
	image: ImageFunction;
}

/** @deprecated Use a static Standard Schema validator instead. Schema factories will be removed in Astro 8. */
type SchemaFactory<S extends BaseSchema> = (context: SchemaContext) => S;

type LoaderConstraint<TData extends { id: string }> =
	| Loader
	| (() =>
			| Array<TData>
			| Promise<Array<TData>>
			| Record<string, Omit<TData, 'id'> & { id?: string }>
			| Promise<Record<string, Omit<TData, 'id'> & { id?: string }>>);

type ContentLayerConfig<
	S extends BaseSchema,
	TLoader extends LoaderConstraint<{ id: string }>,
	TDescriptors extends CollectionDescriptors = CollectionDescriptors,
> = {
	// TODO: Remove the legacy collection type option in Astro 8.
	type?: 'content_layer';
	schema?: S | SchemaFactory<S>;
	loader: TLoader;
	/**
	 * Serializable values identifying the collection, returned by `getCollectionsMetadata()`.
	 * They override the descriptors of the loader with the same key.
	 */
	descriptors?: TDescriptors;
	/**
	 * Keeps the collection's entries in a storage driver instead of the data store bundled
	 * with the site. Requires `experimental.collectionStorageDrivers`.
	 */
	storage?: CollectionStorageDescriptor;
};

type DataCollectionConfig<S extends BaseSchema> = {
	type: 'data';
	schema?: S | SchemaFactory<S>;
};

type ContentCollectionConfig<S extends BaseSchema> = {
	type?: 'content';
	schema?: S | SchemaFactory<S>;
	loader?: never;
};

export type LiveCollectionConfig<
	L extends LiveLoader,
	S extends BaseSchema | undefined = undefined,
	TDescriptors extends CollectionDescriptors = CollectionDescriptors,
> = {
	type?: 'live';
	/** Validates entries at query time. Its parsed output takes precedence over the loader's data type. */
	schema?: S;
	loader: L;
	/**
	 * Serializable values identifying the collection, returned by `getCollectionsMetadata()`.
	 * They override the descriptors of the loader with the same key.
	 */
	descriptors?: TDescriptors;
};

export type CollectionConfig<
	S extends BaseSchema = BaseSchema,
	TLoader extends LoaderConstraint<{ id: string }> = LoaderConstraint<{ id: string }>,
	TDescriptors extends CollectionDescriptors = CollectionDescriptors,
> =
	| ContentCollectionConfig<S>
	| DataCollectionConfig<S>
	| ContentLayerConfig<S, TLoader, TDescriptors>;

export function defineLiveCollection<
	L extends LiveLoader,
	S extends BaseSchema | undefined = undefined,
	const TDescriptors extends CollectionDescriptors = Record<never, never>,
>(config: LiveCollectionConfig<L, S, TDescriptors>): LiveCollectionConfig<L, S, TDescriptors> {
	const importerFilename = getImporterFilename();
	if (importerFilename && !importerFilename.includes('live.config')) {
		throw new AstroError({
			...AstroErrorData.LiveContentConfigError,
			message: AstroErrorData.LiveContentConfigError.message(
				'Live collections must be defined in a `src/live.config.ts` file.',
				importerFilename ?? 'your content config file',
			),
		});
	}
	// Default to live content type if not specified
	config.type ??= LIVE_CONTENT_TYPE;

	if (config.type !== LIVE_CONTENT_TYPE) {
		throw new AstroError({
			...AstroErrorData.LiveContentConfigError,
			message: AstroErrorData.LiveContentConfigError.message(
				'Collections in a live config file must have a type of `live`.',
				importerFilename,
			),
		});
	}

	if (!config.loader) {
		throw new AstroError({
			...AstroErrorData.LiveContentConfigError,
			message: AstroErrorData.LiveContentConfigError.message(
				'Live collections must have a `loader` defined.',
				importerFilename,
			),
		});
	}

	if (!config.loader.loadCollection || !config.loader.loadEntry) {
		throw new AstroError({
			...AstroErrorData.LiveContentConfigError,
			message: AstroErrorData.LiveContentConfigError.message(
				'Live collection loaders must have `loadCollection()` and `loadEntry()` methods. Please check that you are not using a loader intended for build-time collections',
				importerFilename,
			),
		});
	}

	if (isSchemaFactory(config.schema)) {
		throw new AstroError({
			...AstroErrorData.LiveContentConfigError,
			message: AstroErrorData.LiveContentConfigError.message(
				'Live collections do not support schema factories. Pass the schema directly.',
				importerFilename,
			),
		});
	}

	if (config.schema !== undefined && !isStandardSchema(config.schema)) {
		throw new AstroError({
			...AstroErrorData.InvalidCollectionSchemaError,
			message: `Expected a Standard Schema validator in ${importerFilename ?? 'the live content config'}.`,
		});
	}
	return config;
}

export function defineCollection<T extends CollectionConfig, const D extends CollectionDescriptors>(
	config: T & { descriptors: D },
): Omit<T, 'descriptors'> & { descriptors?: D };
export function defineCollection<T extends CollectionConfig>(config: T): T;
export function defineCollection<
	S extends BaseSchema,
	TLoader extends LoaderConstraint<{ id: string }> = LoaderConstraint<{ id: string }>,
	const TDescriptors extends CollectionDescriptors = Record<never, never>,
>(config: CollectionConfig<S, TLoader, TDescriptors>): CollectionConfig<S, TLoader, TDescriptors>;
export function defineCollection(config: CollectionConfig): CollectionConfig {
	const importerFilename = getImporterFilename();

	if (importerFilename?.includes('live.config')) {
		throw new AstroError({
			...AstroErrorData.LiveContentConfigError,
			message: AstroErrorData.LiveContentConfigError.message(
				'Collections in a live config file must use `defineLiveCollection`.',
				importerFilename,
			),
		});
	}

	if ('loader' in config) {
		if (config.type && config.type !== CONTENT_LAYER_TYPE) {
			throw new AstroUserError(
				`A content collection is defined with legacy features (e.g. missing a \`loader\` or has a \`type\`). Check your collection definitions in ${importerFilename ?? 'your content config file'} to ensure that all collections are defined using the current properties.`,
			);
		}
		if (
			typeof config.loader === 'object' &&
			typeof config.loader.load !== 'function' &&
			('loadEntry' in config.loader || 'loadCollection' in config.loader)
		) {
			throw new AstroUserError(
				`Live content collections must be defined in "src/live.config.ts" file. Check the loaders used in "${importerFilename ?? 'your content config file'}" to ensure you are not using a live loader to define a build-time content collection.`,
			);
		}
		config.type = CONTENT_LAYER_TYPE;
	}
	if (!config.type) config.type = 'content';
	return config;
}

type Defined<T> = Exclude<T, undefined>;

type HasSchema<S> = [Defined<S>] extends [never] ? false : true;

type ResolveSchema<S> = S extends BaseSchema ? S : S extends SchemaFactory<infer R> ? R : never;

type CollectionSchema<TCollection> = 'schema' extends keyof TCollection
	? ResolveSchema<Defined<TCollection['schema']>>
	: never;

type LoaderSchema<TCollection> = TCollection extends { loader: { schema: infer S } }
	? Extract<S, BaseSchema>
	: never;

type InferSchemaData<TCollection> =
	HasSchema<CollectionSchema<TCollection>> extends true
		? InferSchemaOutput<Defined<CollectionSchema<TCollection>>>
		: HasSchema<LoaderSchema<TCollection>> extends true
			? InferSchemaOutput<Defined<LoaderSchema<TCollection>>>
			: any;

/**
 * The type of an entry's `data` in the `TName` collection of a content config. `astro sync`
 * writes one of these per collection, so that the names in `DataMap` are known without
 * resolving the config it reads them from — see {@link InferData}.
 */
export type InferCollectionData<TConfig, TName extends string> = [TConfig] extends [never]
	? any
	: TConfig extends { collections: infer TCollections }
		? TName extends keyof TCollections
			? InferSchemaData<TCollections[TName]>
			: any
		: any;

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
type EmptyDataMap = {};

/**
 * Map every collection in a content config to the type of its entry data:
 *
 * ```ts
 * declare module 'astro:content' {
 *   type ContentConfig = typeof import('../src/content.config.js');
 *   interface DataMap extends InferData<ContentConfig> {}
 * }
 * ```
 *
 * This is not how `astro sync` writes `DataMap`, because the whole map cannot be resolved
 * without resolving the config, and the config resolves `reference()`, which needs the
 * collection names. It writes {@link InferCollectionData} per collection instead, so the names
 * are declared up front and only the data behind each one is inferred. Use this when writing
 * a `DataMap` by hand for a config that does not call `reference()`.
 */
export type InferData<TConfig> = [TConfig] extends [never]
	? EmptyDataMap
	: TConfig extends { collections: infer TCollections }
		? { [K in keyof TCollections & string]: InferSchemaData<TCollections[K]> }
		: EmptyDataMap;

type LiveLoaderOf<TCollection> = TCollection extends { loader: infer L } ? L : never;

type InferLiveLoaderTypes<TLoader> =
	TLoader extends LiveLoader<infer TData, infer TEntryFilter, infer TCollectionFilter, infer TError>
		? {
				data: TData;
				entryFilter: TEntryFilter;
				collectionFilter: TCollectionFilter;
				error: TError;
			}
		: { data: never; entryFilter: never; collectionFilter: never; error: never };

/**
 * Everything a live collection is typed by: the data its loader returns (or its schema
 * produces, when it has one) plus the filters and error type the loader accepts.
 */
export type InferLiveCollectionTypes<TCollection> = {
	data: HasSchema<CollectionSchema<TCollection>> extends true
		? InferSchemaOutput<Defined<CollectionSchema<TCollection>>>
		: InferLiveLoaderTypes<LiveLoaderOf<TCollection>>['data'];
	entryFilter: InferLiveLoaderTypes<LiveLoaderOf<TCollection>>['entryFilter'];
	collectionFilter: InferLiveLoaderTypes<LiveLoaderOf<TCollection>>['collectionFilter'];
	error: InferLiveLoaderTypes<LiveLoaderOf<TCollection>>['error'];
};

/** The `InferData` of live collections: every collection in a live config, fully typed. */
export type InferLiveData<TConfig> = [TConfig] extends [never]
	? EmptyDataMap
	: TConfig extends { collections: infer TCollections }
		? { [K in keyof TCollections & string]: InferLiveCollectionTypes<TCollections[K]> }
		: EmptyDataMap;
