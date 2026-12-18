import { existsSync, promises as fs } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pLimit from 'p-limit';
import colors from 'piccolore';
import picomatch from 'picomatch';
import { glob as tinyglobby } from 'tinyglobby';
import type { ContentEntryRenderFunction, ContentEntryType } from '../../types/public/content.js';
import * as AstroErrorData from '@astrojs/runtime/_internal/core/errors/errors-data.js';
import { AstroError } from '@astrojs/runtime/_internal/core/errors/index.js';
import type { DataEntry, RenderedContent } from '../data-store.js';
import { getContentEntryIdAndSlug, posixRelative } from '../utils.js';
import type { Loader } from './types.js';

interface GenerateIdOptions {
	/** The path to the entry file, relative to the base directory. */
	entry: string;

	/** The base directory URL. */
	base: URL;
	/** The parsed, unvalidated data of the entry. */
	data: Record<string, unknown>;
}

interface GlobOptions {
	/** The glob pattern to match files, relative to the base directory */
	pattern: string | Array<string>;
	/** The base directory to resolve the glob pattern from. Relative to the root directory, or an absolute file URL. Defaults to `.` */
	base?: string | URL;
	/**
	 * Function that generates an ID for an entry. Default implementation generates a slug from the entry path.
	 * @returns The ID of the entry. Must be unique per collection.
	 **/
	generateId?: (options: GenerateIdOptions) => string;
	/**
	 * Retains the unparsed body of the file in the data store, in addition to the rendered HTML.
	 * If `false`, `entry.body` will be undefined if the content type has a parser.
	 * Defaults to `true`.
	 */
	retainBody?: boolean;
	/**
	 * When `true`, renderable content entries (e.g. Markdown) will not be eagerly rendered
	 * during content sync. Instead, rendering is deferred until the entry is actually rendered
	 * in a page. This reduces memory usage for large collections with heavy rendered output.
	 * Defaults to `false`.
	 */
	deferRender?: boolean;
}

/**
 * Resolves a glob entry path, relative to `base`, to a file URL.
 */
function resolveEntryUrl(entry: string, base: URL): URL {
	// The `./` prefix keeps a leading `name:` from being parsed as a URL scheme (#17762).
	// `encodeURI` leaves `#` and `?` as-is, which would start a hash or query (#18199).
	return new URL('./' + encodeURI(entry).replace(/[#?]/g, encodeURIComponent), base);
}

async function checkCachedImages(entry: DataEntry, filePath: string, collection: string) {
	for (const imagePath of entry.imageImports ?? []) {
		let field: any = entry.data;
		for (const key of imagePath) {
			field = field?.[key];
		}
		const src = typeof field === 'string' ? field : field?.src;
		if (typeof src !== 'string' || src.startsWith('/')) continue;
		if (!src.startsWith('./') && !src.startsWith('../') && !isAbsolute(src)) continue;
		const stat = await fs
			.stat(resolve(dirname(filePath), src))
			.catch((err: NodeJS.ErrnoException) => {
				if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') throw err;
			});
		if (!stat?.isFile()) {
			throw new AstroError({
				...AstroErrorData.ImageNotFound,
				message: `**${collection} → ${entry.id}** ${AstroErrorData.ImageNotFound.message(src)}`,
				location: { file: filePath, line: 0, column: 0 },
			});
		}
	}
}

function generateIdDefault({ entry, base, data }: GenerateIdOptions, isLegacy?: boolean): string {
	if (data.slug) {
		return String(data.slug);
	}
	const entryURL = resolveEntryUrl(entry, base);
	if (isLegacy) {
		// Legacy behavior: use ID based on path, not slug
		const { id } = getContentEntryIdAndSlug({
			entry: entryURL,
			contentDir: base,
			collection: '',
		});
		return id;
	}
	const { slug } = getContentEntryIdAndSlug({
		entry: entryURL,
		contentDir: base,
		collection: '',
	});
	return slug;
}

function checkPrefix(pattern: string | Array<string>, prefix: string) {
	if (Array.isArray(pattern)) {
		return pattern.some((p) => p.startsWith(prefix));
	}
	return pattern.startsWith(prefix);
}

export const secretLegacyFlag = Symbol('astro.legacy-glob');

/**
 * Loads multiple entries, using a glob pattern to match files.
 * @param pattern A glob pattern to match files, relative to the content directory.
 */

export function glob(globOptions: GlobOptions & { [secretLegacyFlag]?: boolean }): Loader {
	if (checkPrefix(globOptions.pattern, '../')) {
		throw new Error(
			'Glob patterns cannot start with `../`. Set the `base` option to a parent directory instead.',
		);
	}
	if (checkPrefix(globOptions.pattern, '/')) {
		throw new Error(
			'Glob patterns cannot start with `/`. Set the `base` option to a parent directory or use a relative path instead.',
		);
	}

	const isLegacy = !!globOptions[secretLegacyFlag];
	const userGenerateId =
		globOptions?.generateId ?? ((opts: GenerateIdOptions) => generateIdDefault(opts, isLegacy));
	// Coerce to string so numeric ids from YAML don't cause Set strict-equality mismatches
	// against string store keys in the untouched-entries cleanup. See #17624.
	const generateId = (opts: GenerateIdOptions) => String(userGenerateId(opts));

	const fileToIdMap = new Map<string, string>();

	return {
		name: 'glob-loader',
		load: async ({
			config,
			collection,
			logger,
			watcher,
			parseData,
			store,
			generateDigest,
			entryTypes,
			collectionMetadata,
		}) => {
			const renderFunctionByContentType = new WeakMap<
				ContentEntryType,
				ContentEntryRenderFunction
			>();

			const untouchedEntries = new Set(store.keys());
			async function syncData(
				entry: string,
				base: URL,
				entryType?: ContentEntryType,
				oldId?: string,
			) {
				if (!entryType) {
					logger.warn(`No entry type found for ${entry}`);
					return;
				}
				const fileUrl = resolveEntryUrl(entry, base);
				const contents = await fs.readFile(fileUrl, 'utf-8').catch((err) => {
					logger.error(`Error reading ${entry}: ${err.message}`);
					return;
				});

				if (!contents && contents !== '') {
					logger.warn(`No contents found for ${entry}`);
					return;
				}

				const { body, data, rawData } = await entryType.getEntryInfo({
					contents,
					fileUrl,
				});

				const id = generateId({ entry, base, data });

				if (oldId && oldId !== id) {
					store.delete(oldId);
				}

				untouchedEntries.delete(id);

				const existingEntry = store.get(id);

				const filePath = fileURLToPath(fileUrl);
				const relativePath = posixRelative(fileURLToPath(config.root), filePath);
				const digest = generateDigest(contents);

				if (
					existingEntry &&
					existingEntry.digest === digest &&
					existingEntry.filePath === relativePath
				) {
					await checkCachedImages(existingEntry, filePath, collection);
					if (existingEntry.deferredRender) {
						store.addModuleImport(existingEntry.filePath);
					}

					if (existingEntry.assetImports?.length) {
						// Add asset imports for existing entries
						store.addAssetImports(existingEntry.assetImports, existingEntry.filePath);
					}

					fileToIdMap.set(filePath, id);
					return;
				}

				const leadingLines =
					rawData && rawData !== contents
						? (/^(\s*\n)(?:---|\+\+\+)/.exec(contents)?.[1] ?? '')
						: '';
				const parsedData = await parseData({
					id,
					data,
					filePath,
					rawData: leadingLines ? leadingLines + rawData : rawData,
				});

				if (existingEntry && existingEntry.filePath && existingEntry.filePath !== relativePath) {
					// Check the old file still exists - if not, this is likely a rename and
					// the unlink event just hasn't been processed yet
					const oldFilePath = new URL(existingEntry.filePath, config.root);
					if (existsSync(oldFilePath)) {
						const message = AstroErrorData.DuplicateContentEntrySlugError.message(
							collection,
							id,
							existingEntry.filePath,
							relativePath,
						);
						if (config.prerenderConflictBehavior === 'error') {
							throw new AstroError({
								...AstroErrorData.DuplicateContentEntrySlugError,
								message,
							});
						} else if (config.prerenderConflictBehavior !== 'ignore') {
							logger.warn(message);
						}
					}
				}

				if (entryType.getRenderFunction && !globOptions.deferRender) {
					let render = renderFunctionByContentType.get(entryType);

					if (!render) {
						render = await entryType.getRenderFunction(config);
						// Cache the render function for this content type, so it can re-use parsers and other expensive setup
						renderFunctionByContentType.set(entryType, render);
					}
					let rendered: RenderedContent | undefined = undefined;

					try {
						rendered = await render?.(
							{
								id,
								data,
								body,
								filePath,
								digest,
							},
							{ collection: collectionMetadata },
						);
					} catch (error: any) {
						logger.error(`Error rendering ${entry}: ${error.message}`);
						throw error;
					}

					store.set({
						id,
						data: parsedData,
						body: globOptions.retainBody === false ? undefined : body,
						filePath: relativePath,
						digest,
						rendered,
						assetImports: rendered?.metadata?.imagePaths,
					});
				} else if (
					(entryType.getRenderFunction && globOptions.deferRender) ||
					'contentModuleTypes' in entryType
				) {
					store.set({
						id,
						data: parsedData,
						body: globOptions.retainBody === false ? undefined : body,
						filePath: relativePath,
						digest,
						deferredRender: true,
					});
				} else {
					store.set({
						id,
						data: parsedData,
						body: globOptions.retainBody === false ? undefined : body,
						filePath: relativePath,
						digest,
					});
				}

				fileToIdMap.set(filePath, id);
			}

			// For legacy collections, use the collection directory as base if not explicitly set
			let baseDir: URL;
			if (isLegacy && !globOptions.base) {
				baseDir = new URL(`./src/content/${collection}`, config.root);
			} else {
				baseDir = globOptions.base ? new URL(globOptions.base, config.root) : config.root;
			}

			if (!baseDir.pathname.endsWith('/')) {
				baseDir.pathname = `${baseDir.pathname}/`;
			}

			const filePath = fileURLToPath(baseDir);
			const relativePath = relative(fileURLToPath(config.root), filePath);

			const exists = existsSync(baseDir);

			if (!exists) {
				// We warn and don't return because we will still set up the watcher in case the directory is created later
				logger.warn(`The base directory "${fileURLToPath(baseDir)}" does not exist.`);
			}

			const files = await tinyglobby(globOptions.pattern, {
				cwd: fileURLToPath(baseDir),
				expandDirectories: false,
			});

			if (exists && files.length === 0) {
				logger.warn(
					`No files found matching "${globOptions.pattern}" in directory "${relativePath}"`,
				);
			}

			function configForFile(file: string) {
				const ext = file.split('.').at(-1);
				if (!ext) {
					logger.warn(`No extension found for ${file}`);
					return;
				}
				return entryTypes.get(`.${ext}`);
			}

			const limit = pLimit(10);
			const skippedFiles: Array<string> = [];

			const contentDir = new URL('content/', config.srcDir);

			const configFiles = new Set(
				['config.js', 'config.ts', 'config.mjs'].map((file) => new URL(file, contentDir).href),
			);

			function isConfigFile(file: string) {
				const fileUrl = resolveEntryUrl(file, baseDir);
				return configFiles.has(fileUrl.href);
			}

			await Promise.all(
				files.map((entry) => {
					if (isConfigFile(entry)) {
						return;
					}
					return limit(async () => {
						const entryType = configForFile(entry);
						await syncData(entry, baseDir, entryType);
					});
				}),
			);

			const skipCount = skippedFiles.length;

			if (skipCount > 0) {
				const patternList = Array.isArray(globOptions.pattern)
					? globOptions.pattern.join(', ')
					: globOptions.pattern;

				logger.warn(
					`The glob() loader cannot be used for files in ${colors.bold('src/content')} when legacy mode is enabled.`,
				);
				if (skipCount > 10) {
					logger.warn(
						`Skipped ${colors.green(skippedFiles.length)} files that matched ${colors.green(patternList)}.`,
					);
				} else {
					logger.warn(`Skipped the following files that matched ${colors.green(patternList)}:`);
					skippedFiles.forEach((file) => logger.warn(`• ${colors.green(file)}`));
				}
			}

			// Remove entries that were not found this time
			untouchedEntries.forEach((id) => store.delete(id));

			if (!watcher) {
				return;
			}

			watcher.add(filePath);

			// Split negation patterns out and pass them as picomatch's `ignore` option
			// so watcher filtering matches tinyglobby's semantics (set subtraction),
			// not picomatch's default (any-match union). See #17484.
			// A leading `!(` is an extglob ("anything except"), not a negation (#18289).
			const patterns = Array.isArray(globOptions.pattern)
				? globOptions.pattern
				: [globOptions.pattern];
			const isNegation = (p: string) => p.startsWith('!') && !p.startsWith('!(');
			const positivePatterns = patterns.filter((p) => !isNegation(p));
			// tinyglobby also skips directories matching a negation, so `!_docs` excludes
			// everything under `_docs/`. Adding a `/**` variant mirrors that (#18590).
			const negationPatterns = patterns
				.filter(isNegation)
				.flatMap((p) => [p.slice(1), `${p.slice(1)}/**`]);
			const matchesGlob = (entry: string) =>
				!entry.startsWith('../') &&
				picomatch.isMatch(entry, positivePatterns, {
					ignore: negationPatterns.length > 0 ? negationPatterns : undefined,
				});

			const basePath = fileURLToPath(baseDir);

			async function onChange(changedPath: string) {
				const entry = posixRelative(basePath, changedPath);
				if (!matchesGlob(entry)) {
					return;
				}
				const entryType = configForFile(changedPath);
				const baseUrl = pathToFileURL(basePath);
				const oldId = fileToIdMap.get(changedPath);
				try {
					await syncData(entry, baseUrl, entryType, oldId);
					logger.info(`Reloaded data from ${colors.green(entry)}`);
				} catch (e: any) {
					logger.error(`Failed to reload ${entry}: ${e.message}`);
				}
			}

			watcher.on('change', onChange);

			watcher.on('add', onChange);

			watcher.on('unlink', async (deletedPath) => {
				const entry = posixRelative(basePath, deletedPath);
				if (!matchesGlob(entry)) {
					return;
				}
				const id = fileToIdMap.get(deletedPath);
				if (id) {
					store.delete(id);
					fileToIdMap.delete(deletedPath);
				}
			});
		},
	};
}
