import { existsSync, promises as fs } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter } from '@astrojs/internal-helpers/frontmatter';
import type { MarkdownRenderer } from '@astrojs/internal-helpers/markdown';
import PQueue from 'p-queue';
import type { FSWatcher, ViteDevServer } from 'vite';
import xxhash from 'xxhash-wasm';
import type * as z from 'zod/v4';
import {
	AstroError,
	AstroErrorData,
	createSafeError,
} from '@astrojs/runtime/_internal/core/errors/index.js';
import { normalizeEntrypoint } from '../core/entrypoint.js';
import { isSchemaFactory } from '../core/errors/standard-schema.js';
import type { AstroLogger } from '../core/logger/core.js';
import type { AstroSettings } from '../types/astro.js';
import type { ContentEntryType, RefreshContentOptions } from '../types/public/content.js';
import {
	ASSET_IMPORTS_FILE,
	COLLECTIONS_MANIFEST_FILE,
	COLLECTION_FILES_FILE,
	COLLECTIONS_METADATA_FILE,
	CONTENT_LAYER_TYPE,
	MODULES_IMPORTS_FILE,
	STORED_COLLECTIONS_FILE,
} from './consts.js';
import type { RenderedContent } from './data-store.js';
import type { LoaderContext, RenderMarkdownOptions } from './loaders/types.js';
import { getCollectionFiles } from './collection-files.js';
import { writeFileAtomic } from './data-store-writer.js';
import { runHookCollectionsResolved } from '../integrations/hooks.js';
import { type AnyCollectionMetadata, getCollectionsMetadata } from './metadata.js';
import type { MutableDataStore } from './mutable-data-store.js';
import type { CollectionStorageDescriptor } from './storage.js';
import {
	createDriverLoader,
	type LoadCollectionStorageDriver,
	type NormalizedStorageDescriptor,
	writeStoredCollections,
} from './storage-sync.js';
import {
	type ContentObservable,
	getEntryConfigByExtMap,
	getEntryData,
	globalContentConfigObserver,
	loaderReturnSchema,
	resolveCollectionSchema,
	safeStringify,
} from './utils.js';
import { createViteImageSourceResolver } from './image.js';
import { createWatcherWrapper, type WrappedWatcher } from './watcher.js';

export interface ContentLayerOptions {
	store: MutableDataStore;
	settings: AstroSettings;
	logger: AstroLogger;
	watcher?: FSWatcher;
	contentConfigObserver?: ContentObservable;
	viteServer?: ViteDevServer;
	/** Creates the driver of collections with a storage driver. Defaults to importing the entrypoint of their descriptor. */
	loadStorageDriver?: LoadCollectionStorageDriver;
	/**
	 * Whether syncs write the collections with a storage driver. `astro sync` doesn't, as nothing
	 * reads what it would write: builds and dev servers write their own snapshots. Defaults to `true`.
	 */
	writesStoredCollections?: boolean;
	/**
	 * Whether a dev server runs the content layer. Collections with a storage driver are then
	 * written to the dev snapshot again after each change, instead of to new snapshots.
	 */
	dev?: boolean;
}

type CollectionLoader<TData> = () =>
	| Array<TData>
	| Promise<Array<TData>>
	| Record<string, Record<string, unknown>>
	| Promise<Record<string, Record<string, unknown>>>;

export class ContentLayer {
	#logger: AstroLogger;
	#store: MutableDataStore;
	#settings: AstroSettings;
	#watcher?: WrappedWatcher;
	#lastConfigDigest?: string;
	#unsubscribe?: () => void;
	#markdownRenderer?: MarkdownRenderer;
	#generateDigest?: (data: Record<string, unknown> | string) => string;
	#contentConfigObserver: ContentObservable;
	#viteServer?: ViteDevServer;
	#unsubscribeStoreWrites?: () => void;
	#lastResolvedConfigDigest?: string;
	/** The metadata of each build-time collection, when `experimental.collectionMetadata` is enabled. */
	#collectionsMetadata = new Map<string, AnyCollectionMetadata>();
	#loadStorageDriver: LoadCollectionStorageDriver;
	#writesStoredCollections: boolean;
	#dev: boolean;

	#queue: PQueue;

	constructor({
		settings,
		logger,
		store,
		watcher,
		viteServer,
		contentConfigObserver = globalContentConfigObserver,
		loadStorageDriver,
		writesStoredCollections = true,
		dev = false,
	}: ContentLayerOptions) {
		this.#logger = logger;
		this.#loadStorageDriver = loadStorageDriver ?? createDriverLoader();
		this.#writesStoredCollections = writesStoredCollections;
		this.#dev = dev;
		this.#store = store;
		this.#settings = settings;
		this.#contentConfigObserver = contentConfigObserver;
		this.#viteServer = viteServer;
		if (watcher) {
			this.#watcher = createWatcherWrapper(watcher);
		}
		this.#queue = new PQueue({ concurrency: 1 });
		if (watcher) {
			// Loaders update the store outside of syncs when watched files change, so the collection
			// of each file and the collections with a storage driver are written again after each
			// store write. Syncs write them themselves.
			const importsFiles = new Set(
				[ASSET_IMPORTS_FILE, MODULES_IMPORTS_FILE].map((file) =>
					fileURLToPath(new URL(file, settings.dotAstroDir)),
				),
			);
			this.#unsubscribeStoreWrites = store.onFileWritten((path) => {
				if (this.loading || importsFiles.has(path)) return;
				if (settings.config.experimental.collectionMetadata) {
					this.#writeCollectionFiles().catch((error) => {
						this.#logger.error(
							'content',
							`Could not write the collection of content files: ${error.message}`,
						);
					});
				}
				const contentConfig = this.#contentConfigObserver.get();
				if (contentConfig.status !== 'loaded') return;
				const { collections } = contentConfig.config;
				if (
					!Object.values(collections).some(
						(collection) => 'storage' in collection && collection.storage,
					)
				) {
					return;
				}
				this.#queue
					.add(() => this.#writeStoredCollections(collections))
					.catch((error) => {
						this.#logger.error(
							'content',
							`Could not write the collections with a storage driver: ${error.message}`,
						);
					});
			});
		}
	}

	/**
	 * Whether the content layer is currently loading content
	 */
	get loading() {
		return this.#queue.size > 0 || this.#queue.pending > 0;
	}

	get store() {
		return this.#store;
	}

	/**
	 * Watch for changes to the content config and trigger a sync when it changes.
	 */
	watchContentConfig() {
		this.#unsubscribe?.();
		this.#unsubscribe = this.#contentConfigObserver.subscribe((ctx) => {
			if (ctx.status === 'loaded' && ctx.config.digest !== this.#lastConfigDigest) {
				this.sync().catch((error) => {
					this.#logger.error('content', createSafeError(error).message);
				});
			}
		});
	}

	unwatchContentConfig() {
		this.#unsubscribe?.();
	}

	dispose() {
		this.#queue.clear();
		this.#unsubscribe?.();
		this.#unsubscribeStoreWrites?.();
		this.#watcher?.removeAllTrackedListeners();
	}

	async #getGenerateDigest() {
		if (this.#generateDigest) {
			return this.#generateDigest;
		}
		// xxhash is a very fast non-cryptographic hash function that is used to generate a content digest
		// It uses wasm, so we need to load it asynchronously.
		const { h64ToString } = await xxhash();

		this.#generateDigest = (data: unknown) => {
			const dataString = typeof data === 'string' ? data : JSON.stringify(data);
			return h64ToString(dataString);
		};

		return this.#generateDigest;
	}

	async #getLoaderContext({
		collectionName,
		loaderName = 'content',
		parseData,
		refreshContextData,
	}: {
		collectionName: string;
		loaderName: string;
		parseData: LoaderContext['parseData'];
		refreshContextData?: Record<string, unknown>;
	}): Promise<LoaderContext> {
		return {
			collection: collectionName,
			store: this.#store.scopedStore(collectionName),
			meta: this.#store.metaStore(collectionName),
			logger: this.#logger.forkIntegrationLogger(loaderName),
			config: this.#settings.config,
			parseData,
			renderMarkdown: (content, options) =>
				this.#processMarkdown(content, options, this.#collectionsMetadata.get(collectionName)),
			generateDigest: await this.#getGenerateDigest(),
			watcher: this.#watcher,
			refreshContextData,
			collectionMetadata: this.#collectionsMetadata.get(collectionName),
			entryTypes: getEntryConfigByExtMap([
				...this.#settings.contentEntryTypes,
				...this.#settings.dataEntryTypes,
			] as Array<ContentEntryType>),
		};
	}

	async #processMarkdown(
		content: string,
		options?: RenderMarkdownOptions,
		collection?: AnyCollectionMetadata,
	): Promise<RenderedContent> {
		if (!this.#markdownRenderer) {
			const { markdown, image } = this.#settings.config;
			this.#markdownRenderer = await markdown.processor.createRenderer({
				image,
				syntaxHighlight: markdown.syntaxHighlight,
				shikiConfig: markdown.shikiConfig,
				gfm: markdown.gfm,
				smartypants: markdown.smartypants,
			});
		}
		const { frontmatter, content: body } = parseFrontmatter(content);
		const { code, metadata } = await this.#markdownRenderer.render(body, {
			frontmatter,
			fileURL: options?.fileURL,
			collection,
		});
		return {
			html: code,
			metadata: {
				...metadata,
				imagePaths: (metadata.localImagePaths ?? []).concat(metadata.remoteImagePaths ?? []),
			},
		};
	}

	/**
	 * Enqueues a sync job that runs the `load()` method of each collection's loader, which will load the data and save it in the data store.
	 * The loader itself is responsible for deciding whether this will clear and reload the full collection, or
	 * perform an incremental update. After the data is loaded, the data store is written to disk. Jobs are queued,
	 * so that only one sync can run at a time. The function returns a promise that resolves when this sync job is complete.
	 */

	sync(options: RefreshContentOptions = {}): Promise<void> {
		return this.#queue.add(() => this.#doSync(options));
	}

	async #doSync(options: RefreshContentOptions) {
		const imageResolver = this.#viteServer
			? createViteImageSourceResolver(this.#viteServer)
			: undefined;
		let contentConfig = this.#contentConfigObserver.get();
		const logger = this.#logger.forkIntegrationLogger('content');

		if (contentConfig?.status === 'loading') {
			contentConfig = await Promise.race<ReturnType<ContentObservable['get']>>([
				new Promise((resolve) => {
					const unsub = this.#contentConfigObserver.subscribe((ctx) => {
						unsub();
						resolve(ctx);
					});
				}),
				new Promise((resolve) =>
					setTimeout(
						() =>
							resolve({ status: 'error', error: new Error('Content config loading timed out') }),
						5000,
					),
				),
			]);
		}

		switch (contentConfig?.status) {
			case 'loaded':
				// Proceed with sync
				break;
			case 'error':
				// Log error and skip sync
				logger.error(
					`Error loading content config. Skipping sync.\n${contentConfig.error.message}`,
				);
				return;
			case 'does-not-exist':
				// No content config file exists, skip sync silently
				return;
			case 'init':
			case 'loading':
			case undefined:
				// Should have loaded by now, but didn't
				logger.error(
					`Content config not loaded, skipping sync. Status was ${contentConfig?.status}`,
				);
				return;
		}

		logger.info('Syncing content');
		const {
			vite: _vite,
			integrations: _integrations,
			adapter: _adapter,
			...hashableConfig
		} = this.#settings.config;

		const astroConfigDigest = safeStringify(hashableConfig);

		const { digest: currentConfigDigest } = contentConfig.config;
		this.#lastConfigDigest = currentConfigDigest;

		let shouldClear = false;
		const previousConfigDigest = this.#store.metaStore().get('content-config-digest');
		const previousAstroConfigDigest = this.#store.metaStore().get('astro-config-digest');
		const previousAstroVersion = this.#store.metaStore().get('astro-version');

		if (previousAstroConfigDigest && previousAstroConfigDigest !== astroConfigDigest) {
			logger.info('Astro config changed');
			shouldClear = true;
		}

		if (previousConfigDigest && previousConfigDigest !== currentConfigDigest) {
			logger.info('Content config changed');
			shouldClear = true;
		}
		if (previousAstroVersion && previousAstroVersion !== process.env.ASTRO_VERSION) {
			logger.info('Astro version changed');
			shouldClear = true;
		}
		if (shouldClear) {
			logger.info('Clearing content store');
			this.#store.clearAll();
		}
		if (process.env.ASTRO_VERSION) {
			this.#store.metaStore().set('astro-version', process.env.ASTRO_VERSION);
		}
		if (currentConfigDigest) {
			this.#store.metaStore().set('content-config-digest', currentConfigDigest);
		}
		if (astroConfigDigest) {
			this.#store.metaStore().set('astro-config-digest', astroConfigDigest);
		}

		if (!options?.loaders?.length) {
			// Remove all listeners before syncing, as they will be re-added by the loaders, but not if this is a selective sync
			this.#watcher?.removeAllTrackedListeners();
		}

		await this.#resolveCollectionsMetadata(contentConfig.config);

		const backwardsCompatEnabled =
			this.#settings.config.legacy?.collectionsBackwardsCompat ?? false;

		await Promise.all(
			Object.entries(contentConfig.config.collections).map(async ([name, collection]) => {
				// Skip non-content_layer collections unless backwards compat is enabled
				if (collection.type !== CONTENT_LAYER_TYPE && !backwardsCompatEnabled) {
					return;
				}
				// If backwards compat is disabled, skip old-style collections
				if (collection.type !== CONTENT_LAYER_TYPE && !('loader' in collection)) {
					return;
				}

				const loaderName = 'loader' in collection ? (collection as any).loader.name : 'content';
				const { standardSchema } = this.#settings.config.experimental;
				const { schema } = await resolveCollectionSchema(collection, name, standardSchema);

				// If loaders are specified, only sync the specified loaders
				if (
					options?.loaders &&
					'loader' in collection &&
					(typeof collection.loader !== 'object' ||
						!options.loaders.includes((collection as any).loader.name))
				) {
					return;
				}

				const resolved = { ...collection, schema };
				const hasFactory = isSchemaFactory(collection.schema);
				let firstEntry = true;
				const context = await this.#getLoaderContext({
					collectionName: name,
					parseData: ({ id, data, filePath = '', rawData }) => {
						const config = firstEntry || !hasFactory ? resolved : collection;
						firstEntry = false;
						return getEntryData(
							{
								id,
								collection: name,
								unvalidatedData: data,
								_internal: { rawData, filePath, imageResolver },
							},
							config,
							false,
							undefined,
							standardSchema,
						);
					},
					loaderName,
					refreshContextData: options?.context,
				});

				if ('loader' in collection) {
					if (typeof collection.loader === 'function') {
						return simpleLoader(collection.loader as CollectionLoader<{ id: string }>, context);
					}

					if (!collection.loader?.load) {
						throw new Error(`Collection loader for ${name} does not have a load method`);
					}

					return collection.loader.load(context);
				}
			}),
		);
		this.#validateReferences(contentConfig.config.collections, logger);
		await fs.mkdir(this.#settings.config.cacheDir, { recursive: true });
		await fs.mkdir(this.#settings.dotAstroDir, { recursive: true });
		if (this.#writesStoredCollections) {
			await this.#writeStoredCollections(contentConfig.config.collections);
		}
		const assetImportsFile = new URL(ASSET_IMPORTS_FILE, this.#settings.dotAstroDir);
		await this.#store.writeAssetImports(assetImportsFile);
		const modulesImportsFile = new URL(MODULES_IMPORTS_FILE, this.#settings.dotAstroDir);
		await this.#store.writeModuleImports(modulesImportsFile);
		await this.#writeCollectionFiles();
		await this.#store.waitUntilSaveComplete();
		logger.info('Synced content');
		if (this.#settings.config.experimental.contentIntellisense) {
			await this.regenerateCollectionFileManifest();
		}
	}

	/**
	 * Writes the metadata of the build-time collections for `getCollectionsMetadata()`, and
	 * passes it to the `astro:collections:resolved` hook once per content config. Removes it
	 * when `experimental.collectionMetadata` is disabled.
	 */
	async #resolveCollectionsMetadata({
		collections,
		digest,
	}: {
		collections: Record<string, { type?: string }>;
		digest?: string;
	}) {
		const file = new URL(COLLECTIONS_METADATA_FILE, this.#settings.dotAstroDir);
		if (!this.#settings.config.experimental.collectionMetadata) {
			this.#collectionsMetadata = new Map();
			await fs.rm(file, { force: true });
			return;
		}
		const buildTimeCollections = Object.fromEntries(
			Object.entries(collections).filter(
				([, collection]) => collection.type === CONTENT_LAYER_TYPE,
			),
		);
		await fs.mkdir(this.#settings.dotAstroDir, { recursive: true });
		const metadata = getCollectionsMetadata(buildTimeCollections, 'build-time');
		this.#collectionsMetadata = new Map(
			metadata.map((collection) => [collection.name, collection]),
		);
		// Unchanged metadata is not written, so development doesn't reload pages for nothing
		await writeFileAtomic(file, JSON.stringify(metadata));
		if (digest === undefined || digest !== this.#lastResolvedConfigDigest) {
			this.#lastResolvedConfigDigest = digest;
			await runHookCollectionsResolved({
				collections: metadata,
				settings: this.#settings,
				logger: this.#logger,
			});
		}
	}

	/**
	 * Writes the collection of the files compiled as modules when rendered, such as MDX, for
	 * their Markdown plugins. Removes it when `experimental.collectionMetadata` is disabled.
	 */
	async #writeCollectionFiles() {
		const file = new URL(COLLECTION_FILES_FILE, this.#settings.dotAstroDir);
		if (!this.#settings.config.experimental.collectionMetadata) {
			await fs.rm(file, { force: true });
			return;
		}
		const files = getCollectionFiles([...this.#collectionsMetadata.values()], (name) =>
			this.#store.values(name),
		);
		// Unchanged files are not written, so development doesn't recompile modules for nothing
		await writeFileAtomic(file, JSON.stringify(files));
	}

	/**
	 * Writes the collections that have a storage driver to a new snapshot, or to the dev server's
	 * snapshots, and records where they were written. Removes the record when no collection has a
	 * driver.
	 */
	async #writeStoredCollections(
		collections: Record<string, { type?: string; storage?: CollectionStorageDescriptor }>,
	) {
		const manifestFile = new URL(STORED_COLLECTIONS_FILE, this.#settings.dotAstroDir);
		const stored = new Map<string, NormalizedStorageDescriptor>();
		for (const [name, collection] of Object.entries(collections)) {
			if (collection.storage) {
				stored.set(name, {
					...collection.storage,
					entrypoint: normalizeEntrypoint(
						collection.storage.entrypoint,
						this.#settings.config.root,
					),
				});
			}
		}
		if (stored.size === 0) {
			await fs.rm(manifestFile, { force: true });
			return;
		}
		const manifest = await writeStoredCollections({
			collections: stored,
			readEntries: (name) => this.#store.values(name),
			loadDriver: this.#loadStorageDriver,
			dev: this.#dev,
		});
		await fs.writeFile(manifestFile, JSON.stringify(manifest));
	}

	/**
	 * After all loaders complete, walks every entry's data to find reference objects
	 * (`{ id, collection }`) and checks that the referenced entry exists in the store.
	 * This replaces the inline Zod validation that was removed in the Zod 4 upgrade.
	 */
	#validateReferences(collections: Record<string, any>, logger: { error(message: string): void }) {
		const collectionNames = new Set(Object.keys(collections));
		for (const collectionName of collectionNames) {
			for (const entry of this.#store.values(collectionName)) {
				for (const target of entry?.referencedCollections ?? []) {
					if (!collectionNames.has(target)) {
						logger.error(
							`Invalid content reference: entry "${entry.id}" in collection "${collectionName}" references collection "${target}", but that collection does not exist.`,
						);
					}
				}
				if (entry?.data) {
					this.#findInvalidReferences(
						entry.data,
						collectionNames,
						collectionName,
						entry.id,
						logger,
						'',
					);
				}
			}
		}
	}

	#findInvalidReferences(
		value: unknown,
		collectionNames: Set<string>,
		ownerCollection: string,
		ownerId: string,
		logger: { error(message: string): void },
		path: string,
	) {
		if (value == null || typeof value !== 'object') return;

		if (Array.isArray(value)) {
			for (let i = 0; i < value.length; i++) {
				this.#findInvalidReferences(
					value[i],
					collectionNames,
					ownerCollection,
					ownerId,
					logger,
					`${path}[${i}]`,
				);
			}
			return;
		}

		const obj = value as Record<string, unknown>;
		// A reference object has `id` (or `slug`) and `collection` string fields
		if (typeof obj.collection === 'string' && collectionNames.has(obj.collection)) {
			const refId =
				typeof obj.id === 'string' ? obj.id : typeof obj.slug === 'string' ? obj.slug : undefined;
			if (refId !== undefined && !this.#store.has(obj.collection, refId)) {
				const fieldPath = path ? ` (field: ${path})` : '';
				logger.error(
					`Invalid content reference: entry "${ownerId}" in collection "${ownerCollection}"${fieldPath} references "${refId}" in collection "${obj.collection}", but that entry does not exist.`,
				);
			}
			return;
		}

		for (const [key, val] of Object.entries(obj)) {
			this.#findInvalidReferences(
				val,
				collectionNames,
				ownerCollection,
				ownerId,
				logger,
				path ? `${path}.${key}` : key,
			);
		}
	}

	async regenerateCollectionFileManifest() {
		const collectionsManifest = new URL(COLLECTIONS_MANIFEST_FILE, this.#settings.dotAstroDir);
		this.#logger.debug('content', 'Regenerating collection file manifest');
		if (existsSync(collectionsManifest)) {
			try {
				const collections = await fs.readFile(collectionsManifest, 'utf-8');
				const collectionsJson = JSON.parse(collections);
				collectionsJson.entries ??= {};

				for (const { name } of collectionsJson.collections) {
					const entries = this.#store.values(name);
					if (!entries?.[0]?.filePath) {
						continue;
					}
					for (const { filePath } of entries) {
						if (!filePath) {
							continue;
						}
						const key = new URL(filePath, this.#settings.config.root).href.toLowerCase();
						collectionsJson.entries[key] = name;
					}
				}
				await fs.writeFile(collectionsManifest, JSON.stringify(collectionsJson, null, 2));
			} catch {
				this.#logger.error('content', 'Failed to regenerate collection file manifest');
			}
		}
		this.#logger.debug('content', 'Regenerated collection file manifest');
	}
}

async function simpleLoader<TData extends { id: string }>(
	handler: CollectionLoader<TData>,
	context: LoaderContext,
) {
	const unsafeData = await handler();
	const parsedData = loaderReturnSchema.safeParse(unsafeData);

	if (!parsedData.success) {
		const issue = parsedData.error.issues[0] as z.core.$ZodIssueInvalidUnion;

		// Due to this being a union, zod will always throw an "Expected array, received object" error along with the other errors.
		// This error is in the second position if the data is an array, and in the first position if the data is an object.
		const parseIssue = Array.isArray(unsafeData) ? issue.errors[0] : issue.errors[1];

		const error = parseIssue[0];
		const firstPathItem = error.path[0];

		const entry = Array.isArray(unsafeData)
			? unsafeData[firstPathItem as number]
			: unsafeData[firstPathItem as string];

		throw new AstroError({
			...AstroErrorData.ContentLoaderReturnsInvalidId,
			message: AstroErrorData.ContentLoaderReturnsInvalidId.message(context.collection, entry),
		});
	}

	const data = parsedData.data;

	context.store.clear();

	if (Array.isArray(data)) {
		for (const raw of data) {
			if (!raw.id) {
				throw new AstroError({
					...AstroErrorData.ContentLoaderInvalidDataError,
					message: AstroErrorData.ContentLoaderInvalidDataError.message(
						context.collection,
						`Entry missing ID:\n${JSON.stringify({ ...raw, id: undefined }, null, 2)}`,
					),
				});
			}
			const item = await context.parseData({ id: raw.id, data: raw });
			context.store.set({ id: raw.id, data: item });
		}
		return;
	}
	if (typeof data === 'object') {
		for (const [id, raw] of Object.entries(data)) {
			if (raw.id && raw.id !== id) {
				throw new AstroError({
					...AstroErrorData.ContentLoaderInvalidDataError,
					message: AstroErrorData.ContentLoaderInvalidDataError.message(
						context.collection,
						`Object key ${JSON.stringify(id)} does not match ID ${JSON.stringify(raw.id)}`,
					),
				});
			}
			const item = await context.parseData({ id, data: raw });
			context.store.set({ id, data: item });
		}
		return;
	}
	throw new AstroError({
		...AstroErrorData.ExpectedImageOptions,
		message: AstroErrorData.ContentLoaderInvalidDataError.message(
			context.collection,
			`Invalid data type: ${typeof data}`,
		),
	});
}
