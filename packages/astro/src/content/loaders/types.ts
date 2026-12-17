import type { FSWatcher } from 'vite';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type * as z from 'zod/v4/core';
import type { AstroIntegrationLogger } from '../../core/logger/core.js';
import type { AstroConfig } from '../../types/public/config.js';
import type {
	ContentEntryType,
	LiveDataCollection,
	LiveDataEntry,
} from '../../types/public/content.js';
import type { RenderedContent } from '../data-store.js';
import type { CollectionDescriptors, AnyCollectionMetadata } from '../metadata.js';
import type { DataStore, MetaStore } from '../mutable-data-store.js';

export type { DataStore, MetaStore };

export interface RenderMarkdownOptions {
	/** The file URL of the markdown file being rendered */
	fileURL?: URL;
}

export interface ParseDataOptions<TData extends Record<string, unknown>> {
	/** The ID of the entry. Unique per collection */
	id: string;
	/** The raw, unvalidated data of the entry */
	data: TData;
	/** An optional file path, where the entry represents a local file. */
	filePath?: string;
	/** Unparsed entry data with its original line breaks, used to locate validation errors. */
	rawData?: string;
}

export interface LoaderContext {
	/** The unique name of the collection */
	collection: string;
	/** A database to store the actual data */
	store: DataStore;
	/**  A simple KV store, designed for things like sync tokens */
	meta: MetaStore;
	logger: AstroIntegrationLogger;
	/** Astro config, with user config and merged defaults */
	config: AstroConfig;
	/** Validates and parses the data according to the collection schema */
	parseData<TData extends Record<string, unknown>>(props: ParseDataOptions<TData>): Promise<TData>;

	/** Renders markdown content to HTML and metadata */
	renderMarkdown(content: string, options?: RenderMarkdownOptions): Promise<RenderedContent>;

	/** Generates a non-cryptographic content digest. This can be used to check if the data has changed */
	generateDigest(data: Record<string, unknown> | string): string;

	/** When running in dev, this is a filesystem watcher that can be used to trigger updates */
	watcher?: FSWatcher;

	/** If the loader has been triggered by an integration, this may optionally contain extra data set by that integration */
	refreshContextData?: Record<string, unknown>;
	/** @internal */
	entryTypes: Map<string, ContentEntryType>;
	/**
	 * @internal
	 * The metadata of the collection, passed to Markdown plugins. Set when
	 * `experimental.collectionMetadata` is enabled.
	 */
	collectionMetadata?: AnyCollectionMetadata;
}

export type Loader<
	TDescriptors extends CollectionDescriptors = CollectionDescriptors,
	S extends StandardSchemaV1 = z.$ZodType,
> = {
	/** Unique name of the loader, e.g. the npm package name */
	name: string;
	/** Do the actual loading of the data */
	load: (context: LoaderContext) => Promise<void>;
	/** Serializable values identifying the collections that use this loader, returned by `getCollectionsMetadata()`. */
	descriptors?: TDescriptors;
} & (
	| {
			/**
			 * Default validator for entries. A schema in the collection config takes precedence.
			 * Validators other than Zod 4 require `experimental.standardSchema`.
			 */
			schema?: S;
	  }
	| {
			/**
			 * Builds a default validator and TypeScript source that exports an `Entry` type.
			 * Use this when the schema depends on data fetched at build time. A schema in the
			 * collection config takes precedence. Validators other than Zod 4 require `experimental.standardSchema`.
			 */
			createSchema?: () => Promise<{
				schema: S;
				types: string;
			}>;
	  }
);

export interface LoadEntryContext<TEntryFilter = never> {
	filter: TEntryFilter extends never ? { id: string } : TEntryFilter;
	collection: string;
}

export interface LoadCollectionContext<TCollectionFilter = unknown> {
	filter?: TCollectionFilter;
	collection: string;
}

export interface LiveLoader<
	TData extends Record<string, any> = Record<string, any>,
	TEntryFilter extends Record<string, any> | never = never,
	TCollectionFilter extends Record<string, any> | never = never,
	TError extends Error = Error,
	TDescriptors extends CollectionDescriptors = CollectionDescriptors,
> {
	/** Unique name of the loader, e.g. the npm package name */
	name: string;
	/** Serializable values identifying the collections that use this loader, returned by `getCollectionsMetadata()`. */
	descriptors?: TDescriptors;
	/** Load a single entry */
	loadEntry: (
		context: LoadEntryContext<TEntryFilter>,
	) => Promise<LiveDataEntry<TData> | undefined | { error: TError }>;
	/** Load a collection of entries */
	loadCollection: (
		context: LoadCollectionContext<TCollectionFilter>,
	) => Promise<LiveDataCollection<TData> | { error: TError }>;
}
