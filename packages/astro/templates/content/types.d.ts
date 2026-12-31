declare module 'astro:content' {
	export interface RenderResult {
		Content: import('astro/runtime/server/index.js').AstroComponentFactory;
		headings: import('astro').MarkdownHeading[];
		remarkPluginFrontmatter: Record<string, any>;
	}
	interface Render {
		'.md': Promise<RenderResult>;
	}

	export interface RenderedContent {
		html: string;
		metadata?: {
			imagePaths: Array<string>;
			[key: string]: unknown;
		};
	}

	type Flatten<T> = T extends { [K: string]: infer U } ? U : never;

	export type CollectionKey = keyof DataEntryMap;
	export type CollectionEntry<C extends CollectionKey> = Flatten<DataEntryMap[C]>;
	/** A collection entry read with `{ content: false }`, without `body` and `rendered`. */
	export type CollectionEntryWithoutContent<C extends CollectionKey> = Omit<
		CollectionEntry<C>,
		'body' | 'rendered'
	>;
	type ContentOptionEnabled = '@@CONTENT_OPTION_ENABLED@@';
	/** Requires `experimental.collectionStorageDrivers`. */
	export type ReadEntryOptions = ContentOptionEnabled extends true
		? {
				/** When `false`, entries are returned without `body` and `rendered`, and can't be passed to `render()`. */
				content?: boolean;
			}
		: { content?: never };

	type AllValuesOf<T> = T extends any ? T[keyof T] : never;

	export type ReferenceDataEntry<
		C extends CollectionKey,
		E extends keyof DataEntryMap[C] = string,
	> = {
		collection: C;
		id: E;
	};

	export type ReferenceLiveEntry<C extends keyof LiveContentConfig['collections']> = {
		collection: C;
		id: string;
	};

	export function getCollection<
		C extends keyof DataEntryMap,
		E extends CollectionEntryWithoutContent<C>,
	>(
		query: ReadEntryOptions & {
			name: C;
			filter: (entry: CollectionEntryWithoutContent<C>) => entry is E;
			content: false;
		},
	): Promise<E[]>;
	export function getCollection<C extends keyof DataEntryMap>(
		query: ReadEntryOptions & {
			name: C;
			filter?: (entry: CollectionEntryWithoutContent<C>) => unknown;
			content: false;
		},
	): Promise<CollectionEntryWithoutContent<C>[]>;
	export function getCollection<C extends keyof DataEntryMap, E extends CollectionEntry<C>>(
		query: ReadEntryOptions & {
			name: C;
			filter: (entry: CollectionEntry<C>) => entry is E;
		},
	): Promise<E[]>;
	export function getCollection<C extends keyof DataEntryMap>(
		query: ReadEntryOptions & {
			name: C;
			filter?: (entry: CollectionEntry<C>) => unknown;
		},
	): Promise<CollectionEntry<C>[]>;
	export function getCollection<C extends keyof DataEntryMap, E extends CollectionEntry<C>>(
		collection: C,
		filter?: (entry: CollectionEntry<C>) => entry is E,
	): Promise<E[]>;
	export function getCollection<C extends keyof DataEntryMap>(
		collection: C,
		filter?: (entry: CollectionEntry<C>) => unknown,
	): Promise<CollectionEntry<C>[]>;

	type InferDescriptors<T> = T extends { descriptors?: infer D extends object } ? D : {};
	// The config's descriptors override the loader's with the same key. The index signature lets
	// code read a key on every collection, including those that don't set it.
	type MergeDescriptors<TLoader, TConfig> = Omit<
		InferDescriptors<TLoader>,
		keyof InferDescriptors<TConfig>
	> &
		InferDescriptors<TConfig> & { [key: string]: import('astro').JSONValue | undefined };
	type BuildTimeCollectionName = Extract<keyof DataEntryMap, string>;
	type LiveCollectionName = Extract<keyof LiveContentConfig['collections'], string>;
	// `Extract` keeps the collection config with a loader, out of the configs `defineCollection()` may return
	type BuildTimeCollectionConfig<C extends BuildTimeCollectionName> = Extract<
		ContentConfig['collections'][C],
		{ loader: unknown }
	>;
	type BuildTimeCollectionMetadata = {
		[C in BuildTimeCollectionName]: {
			name: C;
			type: 'build-time';
			loader: { name: string };
			descriptors: MergeDescriptors<
				ExtractLoaderConfig<BuildTimeCollectionConfig<C>>,
				BuildTimeCollectionConfig<C>
			>;
		};
	}[BuildTimeCollectionName];
	type LiveCollectionMetadata = {
		[C in LiveCollectionName]: {
			name: C;
			type: 'live';
			loader: { name: string };
			descriptors: MergeDescriptors<
				LiveContentConfig['collections'][C]['loader'],
				LiveContentConfig['collections'][C]
			>;
		};
	}[LiveCollectionName];
	/**
	 * Facts about a collection of the project, never its entries, with one variant for each
	 * collection, and its exact `name` and `descriptors`. Pass `name` to `getCollection()` or
	 * `getLiveCollection()`, depending on `type`. Code that runs outside the project, like
	 * integrations and Markdown plugins, uses `AnyCollectionMetadata` from `astro` instead.
	 */
	export type CollectionMetadata = BuildTimeCollectionMetadata | LiveCollectionMetadata;
	/**
	 * The metadata of the collections that have the descriptors `D`, and optionally the type `T`.
	 * Use it in a type guard, to narrow the result of `getCollectionsMetadata()` with `filter()`.
	 */
	export type CollectionMetadataWith<
		D extends import('astro').CollectionDescriptors,
		T extends CollectionMetadata['type'] = CollectionMetadata['type'],
	> = import('astro').ExtractCollectionMetadata<CollectionMetadata, D, T>;

	/** Returns the metadata of every collection of the project, build-time then live, without loading entries. Requires `experimental.collectionMetadata`. */
	export function getCollectionsMetadata(): Promise<CollectionMetadata[]>;

	export function getLiveCollection<C extends keyof LiveContentConfig['collections']>(
		collection: C,
		filter?: LiveLoaderCollectionFilterType<C>,
	): Promise<
		import('astro').LiveDataCollectionResult<LiveLoaderDataType<C>, LiveLoaderErrorType<C>>
	>;

	export function getEntry<
		C extends keyof DataEntryMap,
		E extends keyof DataEntryMap[C] | (string & {}),
	>(
		entry: ReferenceDataEntry<C, E>,
		options: ReadEntryOptions & { content: false },
	): Promise<CollectionEntryWithoutContent<C> | undefined>;
	export function getEntry<
		C extends keyof DataEntryMap,
		E extends keyof DataEntryMap[C] | (string & {}),
	>(
		collection: C,
		id: E,
		options: ReadEntryOptions & { content: false },
	): Promise<CollectionEntryWithoutContent<C> | undefined>;
	export function getEntry<
		C extends keyof DataEntryMap,
		E extends keyof DataEntryMap[C] | (string & {}),
	>(
		entry: ReferenceDataEntry<C, E>,
		options?: ReadEntryOptions,
	): E extends keyof DataEntryMap[C]
		? Promise<DataEntryMap[C][E]>
		: Promise<CollectionEntry<C> | undefined>;
	export function getEntry<
		C extends keyof DataEntryMap,
		E extends keyof DataEntryMap[C] | (string & {}),
	>(
		collection: C,
		id: E,
		options?: ReadEntryOptions,
	): E extends keyof DataEntryMap[C]
		? string extends keyof DataEntryMap[C]
			? Promise<DataEntryMap[C][E]> | undefined
			: Promise<DataEntryMap[C][E]>
		: Promise<CollectionEntry<C> | undefined>;
	export function getLiveEntry<C extends keyof LiveContentConfig['collections']>(
		collection: C,
		filter: string | LiveLoaderEntryFilterType<C>,
	): Promise<import('astro').LiveDataEntryResult<LiveLoaderDataType<C>, LiveLoaderErrorType<C>>>;

	/** Resolve an array of entry references from the same collection */
	export function getEntries<C extends keyof DataEntryMap>(
		entries: ReferenceDataEntry<C, keyof DataEntryMap[C]>[],
		options: ReadEntryOptions & { content: false },
	): Promise<CollectionEntryWithoutContent<C>[]>;
	export function getEntries<C extends keyof DataEntryMap>(
		entries: ReferenceDataEntry<C, keyof DataEntryMap[C]>[],
		options?: ReadEntryOptions,
	): Promise<CollectionEntry<C>[]>;

	export function render<C extends keyof DataEntryMap>(
		entry: DataEntryMap[C][string],
	): Promise<RenderResult>;

	export function render<C extends keyof LiveContentConfig['collections']>(
		entry: import('astro').LiveDataEntry<LiveLoaderDataType<C>>,
	): Promise<RenderResult>;

	export function reference<
		C extends
			| keyof DataEntryMap
			// Allow generic `string` to avoid excessive type errors in the config
			// if `dev` is not running to update as you edit.
			// Invalid collection names will be caught at build time.
			| (string & {}),
	>(
		collection: C,
	): import('astro/zod').ZodPipe<
		import('astro/zod').ZodString,
		import('astro/zod').ZodTransform<
			C extends keyof DataEntryMap
				? {
						collection: C;
						id: string;
					}
				: never,
			string
		>
	>;

	type ReturnTypeOrOriginal<T> = T extends (...args: any[]) => infer R ? R : T;
	type InferEntrySchema<C extends keyof DataEntryMap> = import('astro/zod').infer<
		ReturnTypeOrOriginal<Required<ContentConfig['collections'][C]>['schema']>
	>;
	type ExtractLoaderConfig<T> = T extends { loader: infer L } ? L : never;
	type InferLoaderSchema<
		C extends keyof DataEntryMap,
		L = ExtractLoaderConfig<ContentConfig['collections'][C]>,
	> = L extends { schema: import('astro/zod').ZodSchema }
		? import('astro/zod').infer<L['schema']>
		: any;

	type DataEntryMap = {
		// @@DATA_ENTRY_MAP@@
	};

	type ExtractLoaderTypes<T> = T extends import('astro/loaders').LiveLoader<
		infer TData,
		infer TEntryFilter,
		infer TCollectionFilter,
		infer TError
	>
		? { data: TData; entryFilter: TEntryFilter; collectionFilter: TCollectionFilter; error: TError }
		: { data: never; entryFilter: never; collectionFilter: never; error: never };
	type ExtractEntryFilterType<T> = ExtractLoaderTypes<T>['entryFilter'];
	type ExtractCollectionFilterType<T> = ExtractLoaderTypes<T>['collectionFilter'];
	type ExtractErrorType<T> = ExtractLoaderTypes<T>['error'];
	type ExtractDataType<T> = ExtractLoaderTypes<T>['data'];

	type LiveLoaderDataType<C extends keyof LiveContentConfig['collections']> =
		LiveContentConfig['collections'][C]['schema'] extends undefined
			? ExtractDataType<LiveContentConfig['collections'][C]['loader']>
			: import('astro/zod').infer<
					Exclude<LiveContentConfig['collections'][C]['schema'], undefined>
				>;
	type LiveLoaderEntryFilterType<C extends keyof LiveContentConfig['collections']> =
		ExtractEntryFilterType<LiveContentConfig['collections'][C]['loader']>;
	type LiveLoaderCollectionFilterType<C extends keyof LiveContentConfig['collections']> =
		ExtractCollectionFilterType<LiveContentConfig['collections'][C]['loader']>;
	type LiveLoaderErrorType<C extends keyof LiveContentConfig['collections']> = ExtractErrorType<
		LiveContentConfig['collections'][C]['loader']
	>;

	export type ContentConfig = '@@CONTENT_CONFIG_TYPE@@';
	export type LiveContentConfig = '@@LIVE_CONTENT_CONFIG_TYPE@@';
}
