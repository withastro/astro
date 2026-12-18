import fsMod from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseFrontmatter } from '@astrojs/internal-helpers/frontmatter';
import { slug as githubSlug } from 'github-slugger';
import colors from 'piccolore';
import type { RunnableDevEnvironment, Rolldown } from 'vite';
import xxhash from 'xxhash-wasm';
import { forEach } from 'neotraverse';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import * as z from 'zod/v4';
import {
	AstroError,
	AstroErrorData,
	MarkdownError,
} from '@astrojs/runtime/_internal/core/errors/index.js';
import { isYAMLParseError } from '@astrojs/internal-helpers/yaml-error';
import { getYamlPathLine } from '@astrojs/internal-helpers/yaml';
import type { ImageMetadata } from '../assets/types.js';
import {
	formatSchemaIssues,
	getIssuePathKeys,
	isSchemaFactory,
	isStandardSchema,
} from '../core/errors/standard-schema.js';
import type { AstroLogger } from '../core/logger/core.js';
import { appendForwardSlash } from '../core/path.js';
import { normalizePath } from '../core/viteUtils.js';
import { checkCollectionSchema, validateSchema } from '../runtime/server/standard-schema.js';
import type { AstroSettings } from '../types/astro.js';
import type { AstroConfig } from '../types/public/config.js';
import type { ContentEntryType, DataEntryType } from '../types/public/content.js';
import {
	type CONTENT_FLAGS,
	CONTENT_LAYER_TYPE,
	CONTENT_MODULE_FLAG,
	DEFERRED_MODULE,
	IMAGE_FIELD_MARKER,
	LIVE_CONTENT_TYPE,
} from './consts.js';
import { image as createImageField, resolveImageField } from './image.js';
import { setAtPathCopying } from './runtime.js';
import { glob, secretLegacyFlag } from './loaders/glob.js';
import type { LoaderContext } from './loaders/types.js';
import { createImage } from './runtime-assets.js';
import { validateCollectionStorage } from './storage.js';

const entryTypeSchema = z
	.object({
		id: z.string({
			error: 'Content entry `id` must be a string',
			// Default to empty string so we can validate properly in the loader
		}),
	})
	.passthrough();

export const loaderReturnSchema = z.union([
	z.array(entryTypeSchema),
	z.record(
		z.string(),
		z
			.object({
				id: z
					.string({
						error: 'Content entry `id` must be a string',
					})
					.optional(),
			})
			.passthrough(),
	),
]);

const INVALID_SCHEMA_MESSAGE =
	'Invalid schema. Expected a Standard Schema validator (https://standardschema.dev), such as a Zod, Valibot or ArkType schema.';

function contentConfigParser(logger: AstroLogger, collectionMetadata: boolean) {
	// Descriptors are ignored, so not checked, while `experimental.collectionMetadata` is disabled
	const descriptors = collectionMetadata
		? z.record(z.string(), z.unknown()).optional()
		: z.unknown().optional();
	return z.object({
		collections: z.record(
			z.string(),
			z.union([
				z.object({
					type: z.literal('content').optional(),
					schema: z.any().optional(),
					loader: z.never().optional(),
				}),
				z.object({
					type: z.literal('data').optional(),
					schema: z.any().optional(),
					loader: z.never().optional(),
				}),
				z.object({
					type: z.literal(CONTENT_LAYER_TYPE),
					schema: z.any().optional(),
					descriptors,
					storage: z
						.object({
							entrypoint: z.union([z.string(), z.instanceof(URL)]),
							config: z.record(z.string(), z.unknown()).optional(),
						})
						.optional(),
					loader: z.union([
						z.function(),
						z.object({
							name: z.string(),
							descriptors,
							load: z.function({
								input: [z.custom<LoaderContext>()],
								output: z.custom<{
									schema?: any;
									types?: string;
								} | void>(),
							}),
							schema: z
								.any()
								.transform((v) => {
									if (isSchemaFactory(v)) {
										logger.warn(
											'content',
											`Your loader's schema is defined using a function. This is no longer supported and the schema will be ignored. Please update your loader to use the \`createSchema()\` utility instead, or report this to the loader author. In a future major version, this will cause the loader to break entirely.`,
										);
										return undefined;
									}
									return v;
								})
								.optional(),
							createSchema: z
								.function({
									input: [],
									output: z.promise(
										z.object({
											schema: z.custom<StandardSchemaV1>(isStandardSchema, INVALID_SCHEMA_MESSAGE),
											types: z.string(),
										}),
									),
								})
								.optional(),
						}),
					]),
				}),
				z.object({
					type: z.literal(LIVE_CONTENT_TYPE).optional().default(LIVE_CONTENT_TYPE),
					schema: z.any().optional(),
					loader: z.function(),
				}),
			]),
		),
	});
}

export type ContentConfig = z.infer<ReturnType<typeof contentConfigParser>> & { digest?: string };
export type CollectionConfig = ContentConfig['collections'][string];

function getStaticSchema(collection: CollectionConfig) {
	if (collection.schema !== undefined) return collection.schema;
	if (collection.type === CONTENT_LAYER_TYPE && typeof collection.loader === 'object') {
		return collection.loader.schema;
	}
}

export async function resolveCollectionSchema(
	collection: CollectionConfig,
	name: string,
	standardSchema: boolean,
	image: () => z.ZodType = () => z.string().transform((src) => createImageField(src)),
): Promise<{ schema?: StandardSchemaV1; types?: string }> {
	let schema = getStaticSchema(collection);
	let types: string | undefined;
	if (schema === undefined) {
		if (
			collection.type !== CONTENT_LAYER_TYPE ||
			typeof collection.loader !== 'object' ||
			!collection.loader.createSchema
		) {
			return {};
		}
		({ schema, types } = await collection.loader.createSchema());
	} else if (isSchemaFactory(schema)) {
		schema = schema({ image });
	}
	checkCollectionSchema(schema, name, standardSchema);
	return { schema, types };
}

type EntryInternal = {
	rawData: string | undefined;
	filePath: string;
	imageResolver?: import('./image.js').ImageSourceResolver;
};

export function parseEntrySlug({
	id,
	collection,
	generatedSlug,
	frontmatterSlug,
}: {
	id: string;
	collection: string;
	generatedSlug: string;
	frontmatterSlug?: unknown;
}) {
	try {
		return z.string().default(generatedSlug).parse(frontmatterSlug);
	} catch {
		throw new AstroError({
			...AstroErrorData.InvalidContentEntrySlugError,
			message: AstroErrorData.InvalidContentEntrySlugError.message(collection, id),
		});
	}
}

export async function getEntryData<
	TInputData extends Record<string, unknown> = Record<string, unknown>,
	TOutputData extends TInputData = TInputData,
>(
	entry: {
		id: string;
		collection: string;
		unvalidatedData: TInputData;
		_internal: EntryInternal;
	},
	collectionConfig: CollectionConfig,
	shouldEmitFile: boolean,
	pluginContext?: Rolldown.PluginContext,
	standardSchema = false,
): Promise<TOutputData> {
	let data = entry.unvalidatedData as TOutputData;

	let schema = collectionConfig.schema;
	const imageResolver = entry._internal.imageResolver;

	if (isSchemaFactory(schema)) {
		const image = pluginContext
			? createImage(pluginContext, shouldEmitFile, entry._internal.filePath)
			: undefined;
		({ schema } = await resolveCollectionSchema(
			collectionConfig,
			entry.collection,
			standardSchema,
			image,
		));
	}

	try {
		if (schema) {
			const result = await validateSchema(schema, data);
			if (result.issues) {
				throw new AstroError({
					...AstroErrorData.InvalidContentEntryDataError,
					message: AstroErrorData.InvalidContentEntryDataError.message(
						entry.collection,
						entry.id,
						formatSchemaIssues(result.issues),
					),
					location: {
						file: entry._internal.filePath,
						line: getEntryErrorLine(entry._internal.rawData, result.issues[0]?.path),
						column: 0,
					},
				});
			}
			data = result.value as TOutputData;
		}
		return (await resolveImageFields(data, entry._internal.filePath, imageResolver)) as TOutputData;
	} catch (error) {
		if (error instanceof AstroError && error.name === AstroErrorData.ImageNotFound.name) {
			throw new AstroError({
				...AstroErrorData.ImageNotFound,
				message: `**${entry.collection} → ${entry.id}** ${error.message}`,
				location: {
					file: entry._internal.filePath,
					line: 0,
					column: 0,
				},
			});
		}
		throw error;
	}
}

async function resolveImageFields(
	data: Record<string, unknown>,
	filePath: string,
	resolver?: import('./image.js').ImageSourceResolver,
): Promise<Record<string, unknown>> {
	const markers: { path: (string | number)[]; value: ImageMetadata }[] = [];
	forEach(data, (ctx, value) => {
		if (value && typeof value === 'object' && IMAGE_FIELD_MARKER in value) {
			markers.push({
				path: ctx.path.map((segment) => segment as string | number),
				value: value as ImageMetadata,
			});
		}
	});
	for (const marker of markers) {
		data = setAtPathCopying(
			data,
			marker.path,
			await resolveImageField(marker.value, filePath, resolver),
		);
	}
	return data;
}

export function getContentEntryExts(settings: Pick<AstroSettings, 'contentEntryTypes'>) {
	return settings.contentEntryTypes.flatMap((t) => t.extensions);
}

export function getDataEntryExts(settings: Pick<AstroSettings, 'dataEntryTypes'>) {
	return settings.dataEntryTypes.flatMap((t) => t.extensions);
}

export function getEntryConfigByExtMap<TEntryType extends ContentEntryType | DataEntryType>(
	entryTypes: TEntryType[],
): Map<string, TEntryType> {
	const map = new Map<string, TEntryType>();
	for (const entryType of entryTypes) {
		for (const ext of entryType.extensions) {
			map.set(ext, entryType);
		}
	}
	return map;
}

export async function getSymlinkedContentCollections({
	contentDir,
	logger,
	fs,
}: {
	contentDir: URL;
	logger: AstroLogger;
	fs: typeof fsMod;
}): Promise<Map<string, string>> {
	const contentPaths = new Map<string, string>();
	const contentDirPath = fileURLToPath(contentDir);
	try {
		if (!fs.existsSync(contentDirPath) || !fs.lstatSync(contentDirPath).isDirectory()) {
			return contentPaths;
		}
	} catch {
		// Ignore if there isn't a valid content directory
		return contentPaths;
	}
	try {
		const contentDirEntries = await fs.promises.readdir(contentDir, { withFileTypes: true });
		for (const entry of contentDirEntries) {
			if (entry.isSymbolicLink()) {
				const entryPath = path.join(contentDirPath, entry.name);
				const realPath = await fs.promises.realpath(entryPath);
				contentPaths.set(normalizePath(realPath), entry.name);
			}
		}
	} catch (e) {
		logger.warn('content', `Error when reading content directory "${contentDir}"`);
		logger.debug('content', e);
		// If there's an error, return an empty map
		return new Map<string, string>();
	}

	return contentPaths;
}

export function reverseSymlink({
	entry,
	symlinks,
	contentDir,
}: {
	entry: string | URL;
	contentDir: string | URL;
	symlinks?: Map<string, string>;
}): string {
	const entryPath = normalizePath(typeof entry === 'string' ? entry : fileURLToPath(entry));
	const contentDirPath = typeof contentDir === 'string' ? contentDir : fileURLToPath(contentDir);
	if (!symlinks || symlinks.size === 0) {
		return entryPath;
	}

	for (const [realPath, symlinkName] of symlinks) {
		if (entryPath.startsWith(realPath)) {
			return normalizePath(path.join(contentDirPath, symlinkName, entryPath.replace(realPath, '')));
		}
	}
	return entryPath;
}

export function getEntryCollectionName({
	contentDir,
	entry,
}: Pick<ContentPaths, 'contentDir'> & { entry: string | URL }) {
	const entryPath = typeof entry === 'string' ? entry : fileURLToPath(entry);
	const rawRelativePath = path.relative(fileURLToPath(contentDir), entryPath);
	const collectionName = path.dirname(rawRelativePath).split(path.sep)[0];
	const isOutsideCollection =
		!collectionName || collectionName === '' || collectionName === '..' || collectionName === '.';

	if (isOutsideCollection) {
		return undefined;
	}

	return collectionName;
}

export function getDataEntryId({
	entry,
	contentDir,
	collection,
}: Pick<ContentPaths, 'contentDir'> & { entry: URL; collection: string }): string {
	const relativePath = getRelativeEntryPath(entry, collection, contentDir);
	const withoutFileExt = normalizePath(relativePath).replace(
		new RegExp(path.extname(relativePath) + '$'),
		'',
	);

	return withoutFileExt;
}

export function getContentEntryIdAndSlug({
	entry,
	contentDir,
	collection,
}: Pick<ContentPaths, 'contentDir'> & { entry: URL; collection: string }): {
	id: string;
	slug: string;
} {
	const relativePath = getRelativeEntryPath(entry, collection, contentDir);
	const withoutFileExt = relativePath.replace(new RegExp(path.extname(relativePath) + '$'), '');
	const rawSlugSegments = withoutFileExt.split(path.sep);

	const slug = rawSlugSegments
		// Slugify each route segment to handle capitalization and spaces.
		// Note: using `slug` instead of `new Slugger()` means no slug deduping.
		.map((segment) => githubSlug(segment))
		.join('/')
		.replace(/\/index$/, '');

	const res = {
		id: normalizePath(relativePath),
		slug,
	};
	return res;
}

function getRelativeEntryPath(entry: URL, collection: string, contentDir: URL) {
	const relativeToContent = path.relative(fileURLToPath(contentDir), fileURLToPath(entry));
	const relativeToCollection = path.relative(collection, relativeToContent);
	return relativeToCollection;
}

function isParentDirectory(parent: URL, child: URL) {
	const relative = path.relative(fileURLToPath(parent), fileURLToPath(child));
	return !relative.startsWith('..') && !path.isAbsolute(relative);
}

export function getEntryType(
	entryPath: string,
	paths: Pick<ContentPaths, 'config' | 'contentDir' | 'root'>,
	contentFileExts: string[],
	dataFileExts: string[],
): 'content' | 'data' | 'config' | 'ignored' {
	const { ext } = path.parse(entryPath);
	const fileUrl = pathToFileURL(entryPath);

	const dotAstroDir = new URL('./.astro/', paths.root);

	if (fileUrl.href === paths.config.url.href) {
		return 'config';
	} else if (hasUnderscoreBelowContentDirectoryPath(fileUrl, paths.contentDir)) {
		return 'ignored';
	} else if (isParentDirectory(dotAstroDir, fileUrl)) {
		return 'ignored';
	} else if (contentFileExts.includes(ext)) {
		return 'content';
	} else if (dataFileExts.includes(ext)) {
		return 'data';
	} else {
		return 'ignored';
	}
}

function hasUnderscoreBelowContentDirectoryPath(
	fileUrl: URL,
	contentDir: ContentPaths['contentDir'],
): boolean {
	const parts = fileUrl.pathname.replace(contentDir.pathname, '').split('/');
	for (const part of parts) {
		if (part.startsWith('_')) return true;
	}
	return false;
}

function getEntryErrorLine(rawData: string | undefined, issuePath: StandardSchemaV1.Issue['path']) {
	if (!rawData || !issuePath?.length) return 0;
	const keys = getIssuePathKeys(issuePath);
	const yamlLine = getYamlPathLine(rawData, keys);
	if (yamlLine !== undefined) return yamlLine;
	// TOML frontmatter uses assignments instead of YAML mapping keys.
	return (
		rawData.split('\n').findIndex((line) => {
			const equals = line.indexOf('=');
			return equals !== -1 && line.slice(0, equals).trimEnd() === String(keys[0]);
		}) + 1
	);
}

export function safeParseFrontmatter(source: string, id?: string) {
	try {
		return parseFrontmatter(source, { frontmatter: 'empty-with-spaces' });
	} catch (err: any) {
		const markdownError = new MarkdownError({
			name: 'MarkdownError',
			message: err.message,
			stack: err.stack,
			location: id
				? {
						file: id,
					}
				: undefined,
		});

		if (isYAMLParseError(err)) {
			const position = err.linePos?.[0];
			if (position) {
				markdownError.setLocation({
					file: id,
					line: position.line - 1,
					column: position.col - 1,
				});
			}

			markdownError.setMessage(err.message);
		}

		throw markdownError;
	}
}

/**
 * The content config is loaded separately from other `src/` files.
 * This global observable lets dependent plugins (like the content flag plugin)
 * subscribe to changes during dev server updates.
 */
export const globalContentConfigObserver = contentObservable({ status: 'init' });

export function hasContentFlag(viteId: string, flag: (typeof CONTENT_FLAGS)[number]): boolean {
	const flags = new URLSearchParams(viteId.split('?')[1] ?? '');
	return flags.has(flag);
}

export function isDeferredModule(viteId: string): boolean {
	const flags = new URLSearchParams(viteId.split('?')[1] ?? '');
	return flags.has(CONTENT_MODULE_FLAG);
}

function invalidateConfigModule(environment: RunnableDevEnvironment, configPathname: string) {
	// Module graph lookups are keyed by Vite-normalized paths (forward slashes on Windows).
	const file = normalizePath(configPathname);
	const timestamp = Date.now();
	const { evaluatedModules } = environment.runner;
	// The module runner keys its cache by the URL passed to import(), while the module graph
	// keys it by the resolved ID. Looking up by URL handles paths that resolve through symlinks
	// (e.g. macOS /var -> /private); the normalized file path is used as a fallback.
	const runnerModule = evaluatedModules.getModuleByUrl(configPathname);
	if (runnerModule) {
		const module = environment.moduleGraph.getModuleById(runnerModule.id);
		if (module) environment.moduleGraph.invalidateModule(module, undefined, timestamp, true);
		evaluatedModules.invalidateModule(runnerModule);
	}
	for (const mod of environment.moduleGraph.getModulesByFile(file) ?? []) {
		environment.moduleGraph.invalidateModule(mod, undefined, timestamp, true);
	}
	for (const mod of evaluatedModules.getModulesByFile(file) ?? []) {
		evaluatedModules.invalidateModule(mod);
	}
}

async function loadContentConfig({
	fs,
	settings,
	environment,
	logger,
}: {
	fs: typeof fsMod;
	settings: AstroSettings;
	environment: RunnableDevEnvironment;
	logger: AstroLogger;
}): Promise<ContentConfig | undefined> {
	const contentPaths = getContentPaths(
		settings.config,
		fs,
		settings.config.legacy?.collectionsBackwardsCompat,
	);
	if (!contentPaths.config.exists) {
		return undefined;
	}
	const configPathname = fileURLToPath(contentPaths.config.url);
	// The digest must match the evaluated config, or the store gets re-parsed with a stale schema
	// under the new digest. A data file change can trigger this load before Vite has processed a
	// simultaneous config change, so read the source first and drop the cached module (#18798).
	const configSource = await fs.promises.readFile(configPathname, 'utf-8');
	invalidateConfigModule(environment, configPathname);
	const unparsedConfig = await environment.runner.import(configPathname);

	const config = contentConfigParser(
		logger,
		settings.config.experimental.collectionMetadata,
	).safeParse(unparsedConfig);
	if (config.success) {
		for (const [name, collection] of Object.entries(config.data.collections)) {
			const schema = getStaticSchema(collection);
			if (schema !== undefined && !isSchemaFactory(schema)) {
				checkCollectionSchema(schema, name, settings.config.experimental.standardSchema);
			}
		}
		validateCollectionStorage(
			config.data.collections,
			settings.config.experimental.collectionStorageDrivers,
		);
		// Generate a digest of the config file so we can invalidate the cache if it changes
		const hasher = await xxhash();
		const digest = hasher.h64ToString(configSource);
		return { ...config.data, digest };
	} else {
		const message = config.error.issues
			.map((issue) => `  → ${colors.green(issue.path.join('.'))}: ${colors.red(issue.message)}`)
			.join('\n');
		logger.error('content', `There was a problem with your content config:\n\n${message}\n`);
		const liveCollections = Object.entries(unparsedConfig.collections ?? {}).filter(
			([, collection]: [string, any]) => collection?.type === LIVE_CONTENT_TYPE,
		);
		if (liveCollections.length > 0) {
			throw new AstroError({
				...AstroErrorData.LiveContentConfigError,
				message: AstroErrorData.LiveContentConfigError.message(
					'Live collections must be defined in a `src/live.config.ts` file.',
					path.relative(fileURLToPath(settings.config.root), configPathname),
				),
			});
		}
		return undefined;
	}
}

async function autogenerateCollections({
	config,
	settings,
	fs,
	logger,
}: {
	config?: ContentConfig;
	settings: AstroSettings;
	fs: typeof fsMod;
	logger: AstroLogger;
}): Promise<ContentConfig | undefined> {
	if (!config) {
		return config;
	}

	if (!settings.config.legacy?.collectionsBackwardsCompat) {
		return config;
	}

	const contentDir = new URL('./content/', settings.config.srcDir);
	const collections: Record<string, CollectionConfig> = config.collections ?? {};

	const contentExts = getContentEntryExts(settings);
	const dataExts = getDataEntryExts(settings);

	const contentPattern = globWithUnderscoresIgnored('', contentExts);
	const dataPattern = globWithUnderscoresIgnored('', dataExts);

	let usesContentLayer = false;
	for (const collectionName of Object.keys(collections)) {
		const collection = collections[collectionName];

		if (collection?.type === CONTENT_LAYER_TYPE || collection?.type === LIVE_CONTENT_TYPE) {
			usesContentLayer = true;
			continue;
		}

		const isDataCollection = collection?.type === 'data';
		const base = new URL(`${collectionName}/`, contentDir);

		collections[collectionName] = {
			...collection,
			type: CONTENT_LAYER_TYPE,
			loader: glob({
				base,
				pattern: isDataCollection ? dataPattern : contentPattern,
				[secretLegacyFlag]: true,
			}) as any,
		};
	}

	if (!usesContentLayer && fs.existsSync(contentDir)) {
		const orphanedCollections = [];
		for (const entry of await fs.promises.readdir(contentDir, { withFileTypes: true })) {
			const collectionName = entry.name;

			if (['_', '.'].includes(collectionName.at(0) ?? '')) {
				continue;
			}

			if (entry.isDirectory() && !(collectionName in collections)) {
				orphanedCollections.push(collectionName);
				const base = new URL(`${collectionName}/`, contentDir);
				collections[collectionName] = {
					type: CONTENT_LAYER_TYPE,
					loader: glob({
						base,
						pattern: contentPattern,
						[secretLegacyFlag]: true,
					}) as any,
				};
			}
		}

		if (orphanedCollections.length > 0) {
			logger.warn(
				'SKIP_FORMAT',
				`
Auto-generating collections for folders in "src/content/" that are not defined as collections.
This is deprecated, so you should define these collections yourself in "src/content.config.ts".
The following collections have been auto-generated: ${orphanedCollections
					.map((name) => colors.green(name))
					.join(', ')}\n`,
			);
		}
	}

	return { ...config, collections };
}

export async function reloadContentConfigObserver({
	observer = globalContentConfigObserver,
	...loadContentConfigOpts
}: {
	fs: typeof fsMod;
	settings: AstroSettings;
	environment: RunnableDevEnvironment;
	observer?: ContentObservable;
	logger: AstroLogger;
}) {
	observer.set({ status: 'loading' });
	try {
		let config = await loadContentConfig(loadContentConfigOpts);

		config = await autogenerateCollections({
			config,
			...loadContentConfigOpts,
		});

		if (config) {
			observer.set({ status: 'loaded', config });
		} else {
			observer.set({ status: 'does-not-exist' });
		}
	} catch (e) {
		observer.set({
			status: 'error',
			error: e instanceof Error ? e : new AstroError(AstroErrorData.UnknownContentCollectionError),
		});
	}
}

type ContentCtx =
	| { status: 'init' }
	| { status: 'loading' }
	| { status: 'does-not-exist' }
	| { status: 'loaded'; config: ContentConfig }
	| { status: 'error'; error: Error };

type Observable<C> = {
	get: () => C;
	set: (ctx: C) => void;
	subscribe: (fn: (ctx: C) => void) => () => void;
};

export type ContentObservable = Observable<ContentCtx>;

function contentObservable(initialCtx: ContentCtx): ContentObservable {
	type Subscriber = (ctx: ContentCtx) => void;
	const subscribers = new Set<Subscriber>();
	let ctx = initialCtx;
	function get() {
		return ctx;
	}
	function set(_ctx: ContentCtx) {
		ctx = _ctx;
		subscribers.forEach((fn) => fn(ctx));
	}
	function subscribe(fn: Subscriber) {
		subscribers.add(fn);
		return () => {
			subscribers.delete(fn);
		};
	}
	return {
		get,
		set,
		subscribe,
	};
}

export type ContentPaths = {
	root: URL;
	contentDir: URL;
	assetsDir: URL;
	typesTemplate: URL;
	virtualModTemplate: URL;
	config: {
		exists: boolean;
		url: URL;
	};
	liveConfig: {
		exists: boolean;
		url: URL;
	};
};

export function getContentPaths(
	{ srcDir, root }: Pick<AstroConfig, 'root' | 'srcDir'>,
	fs: typeof fsMod = fsMod,
	legacyCollectionsBackwardsCompat = false,
): ContentPaths {
	const pkgBase = new URL('../../', import.meta.url);
	const configStats = searchConfig(fs, srcDir);

	if (!configStats.exists) {
		const legacyConfigStats = searchLegacyConfig(fs, srcDir);
		if (legacyConfigStats.exists) {
			if (!legacyCollectionsBackwardsCompat) {
				const relativePath = path.relative(
					fileURLToPath(root),
					fileURLToPath(legacyConfigStats.url),
				);
				throw new AstroError({
					...AstroErrorData.LegacyContentConfigError,
					message: AstroErrorData.LegacyContentConfigError.message(relativePath),
				});
			}
			// Use legacy config path when backwards compat is enabled
			return getContentPathsWithConfig(root, srcDir, pkgBase, legacyConfigStats, fs);
		}
	}

	const liveConfigStats = searchLiveConfig(fs, srcDir);
	return {
		root: new URL('./', root),
		contentDir: new URL('./content/', srcDir),
		assetsDir: new URL('./assets/', srcDir),
		typesTemplate: new URL('templates/content/types.d.ts', pkgBase),
		virtualModTemplate: new URL('templates/content/module.mjs', pkgBase),
		config: configStats,
		liveConfig: liveConfigStats,
	};
}

function getContentPathsWithConfig(
	root: string | URL,
	srcDir: URL,
	pkgBase: URL,
	configStats: { exists: boolean; url: URL },
	fs: typeof fsMod,
): ContentPaths {
	const liveConfigStats = searchLiveConfig(fs, srcDir);
	return {
		root: new URL('./', root),
		contentDir: new URL('./content/', srcDir),
		assetsDir: new URL('./assets/', srcDir),
		typesTemplate: new URL('templates/content/types.d.ts', pkgBase),
		virtualModTemplate: new URL('templates/content/module.mjs', pkgBase),
		config: configStats,
		liveConfig: liveConfigStats,
	};
}

function searchConfig(fs: typeof fsMod, srcDir: URL): { exists: boolean; url: URL } {
	const paths = [
		'content.config.mjs',
		'content.config.js',
		'content.config.mts',
		'content.config.ts',
	];
	return search(fs, srcDir, paths);
}

function searchLegacyConfig(fs: typeof fsMod, srcDir: URL): { exists: boolean; url: URL } {
	const paths = [
		'content/config.ts',
		'content/config.js',
		'content/config.mjs',
		'content/config.mts',
	];
	return search(fs, srcDir, paths);
}

function searchLiveConfig(fs: typeof fsMod, srcDir: URL): { exists: boolean; url: URL } {
	const paths = ['live.config.mjs', 'live.config.js', 'live.config.mts', 'live.config.ts'];
	return search(fs, srcDir, paths);
}

function search(fs: typeof fsMod, srcDir: URL, paths: string[]): { exists: boolean; url: URL } {
	const urls = paths.map((p) => new URL(`./${p}`, srcDir));
	for (const file of urls) {
		if (fs.existsSync(file)) {
			return { exists: true, url: file };
		}
	}
	return { exists: false, url: urls[0] };
}

/**
 * Check for slug in content entry frontmatter and validate the type,
 * falling back to the `generatedSlug` if none is found.
 */
export async function getEntrySlug({
	id,
	collection,
	generatedSlug,
	contentEntryType,
	fileUrl,
	fs,
}: {
	fs: typeof fsMod;
	id: string;
	collection: string;
	generatedSlug: string;
	fileUrl: URL;
	contentEntryType: Pick<ContentEntryType, 'getEntryInfo'>;
}) {
	let contents: string;
	try {
		contents = await fs.promises.readFile(fileUrl, 'utf-8');
	} catch (e) {
		// File contents should exist. Raise unexpected error as "unknown" if not.
		throw new AstroError(AstroErrorData.UnknownContentCollectionError, { cause: e });
	}
	const { slug: frontmatterSlug } = await contentEntryType.getEntryInfo({
		fileUrl,
		contents,
	});
	return parseEntrySlug({ generatedSlug, frontmatterSlug, id, collection });
}

function getExtGlob(exts: string[]) {
	return exts.length === 1
		? // Wrapping {...} breaks when there is only one extension
			exts[0]
		: `{${exts.join(',')}}`;
}

function globWithUnderscoresIgnored(relContentDir: string, exts: string[]): string[] {
	const extGlob = getExtGlob(exts);
	const contentDir = relContentDir.length > 0 ? appendForwardSlash(relContentDir) : relContentDir;
	return [
		`${contentDir}**/*${extGlob}`,
		`!${contentDir}**/_*/**/*${extGlob}`,
		`!${contentDir}**/_*${extGlob}`,
	];
}

/**
 * Convert a platform path to a posix path.
 */
function posixifyPath(filePath: string) {
	return filePath.split(path.sep).join('/');
}

/**
 * Unlike `path.posix.relative`, this function will accept a platform path and return a posix path.
 */
export function posixRelative(from: string, to: string) {
	return posixifyPath(path.relative(from, to));
}

export function contentModuleToId(fileName: string) {
	const params = new URLSearchParams(DEFERRED_MODULE);
	params.set('fileName', fileName);
	params.set(CONTENT_MODULE_FLAG, 'true');
	return `${DEFERRED_MODULE}?${params.toString()}`;
}

// Based on https://github.com/sindresorhus/safe-stringify
function safeStringifyReplacer(seen: WeakSet<object>) {
	return function (_key: string, value: unknown) {
		if (!(value !== null && typeof value === 'object')) {
			return value;
		}
		if (seen.has(value)) {
			return '[Circular]';
		}
		seen.add(value);
		const newValue = Array.isArray(value) ? [] : {};
		for (const [key2, value2] of Object.entries(value)) {
			(newValue as Record<string, unknown>)[key2] = safeStringifyReplacer(seen)(key2, value2);
		}
		seen.delete(value);
		return newValue;
	};
}
export function safeStringify(value: unknown) {
	const seen = new WeakSet();
	return JSON.stringify(value, safeStringifyReplacer(seen));
}
