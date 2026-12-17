import type * as fsMod from 'node:fs';
import { basename, extname, isAbsolute, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import MagicString from 'magic-string';
import picomatch from 'picomatch';
import type * as vite from 'vite';
import { pathToDirectoryURL } from '../core/build/common.js';
import { AstroError, AstroErrorData } from '@astrojs/runtime/_internal/core/errors/index.js';
import type { AstroLogger } from '../core/logger/core.js';
import { appendForwardSlash, removeQueryString } from '../core/path.js';
import { normalizePath } from '../core/viteUtils.js';
import { ASTRO_VITE_ENVIRONMENT_NAMES } from '../core/constants.js';
import { isAstroServerEnvironment } from '../environments.js';
import type { AstroSettings } from '../types/astro.js';
import {
	RESOLVED_VIRTUAL_GET_IMAGE_ID,
	RESOLVED_VIRTUAL_IMAGE_STYLES_ID,
	RESOLVED_VIRTUAL_MODULE_ID,
	VALID_INPUT_FORMATS,
	VIRTUAL_GET_IMAGE_ID,
	VIRTUAL_IMAGE_STYLES_ID,
	VIRTUAL_MODULE_ID,
	VIRTUAL_SERVICE_ID,
	IMAGE_SERVICE_ENVIRONMENT_NAME,
} from './consts.js';
import { RUNTIME_VIRTUAL_MODULE_ID } from './fonts/constants.js';
import { fontsPlugin } from './fonts/vite-plugin-fonts.js';
import { getAssetsPrefix } from './utils/getAssetsPrefix.js';
import { ASSETS_ESM_PLUGIN_NAME, type AssetsPluginApi, emitClientAsset } from './utils/assets.js';
import { emitImageMetadata } from './utils/node.js';
import { CONTENT_IMAGE_FLAG } from '../content/consts.js';
import { getImageAssetModule } from './utils/image-asset-code.js';
import { getImageServiceConfig } from './utils/service-config.js';
import type { StaticImageConfig } from './utils/static-image.js';
import { makeSvgComponent, parseSvgComponentData } from './svg/utils.js';

const assetRegex = new RegExp(`\\.(${VALID_INPUT_FORMATS.join('|')})`, 'i');
const assetRegexEnds = new RegExp(`\\.(${VALID_INPUT_FORMATS.join('|')})$`, 'i');

/**
 * Serializes an output directory relative to the server directory so the image endpoint can
 * resolve it at runtime. Directories on a different Windows drive have no relative path, so
 * the absolute `file://` URL is kept instead.
 */
function toRelativeDir(serverDirPath: string, dir: URL): string {
	const rel = relative(serverDirPath, fileURLToPath(dir));
	if (isAbsolute(rel)) {
		return dir.href;
	}
	if (rel === '') {
		return './';
	}
	return rel.split(sep).join('/') + '/';
}

/** Serializes a project file path relative to the project root, so it stays portable. */
function toRelativeFsPath(root: URL, fsPath: string): string {
	return relative(fileURLToPath(root), fsPath).split(sep).join('/');
}
/**
 * Emitted into the `astro:assets` virtual modules: the `AstroRuntimeLogger` handed to the
 * image service hooks called by `getImage()` and `inferRemoteSize()`.
 *
 * The logger is built from `virtual:astro:logger` rather than the manifest, for the same
 * reason `astro:content` does it (see `templates/content/module.mjs`): the logger module is
 * a leaf, so reaching the user's configured destination through it cannot drag every
 * renderer and page into the importer's module graph.
 */
const RUNTIME_LOGGER_SETUP = `
	import { createConsoleLogger as _createConsoleLogger } from "astro/logger/console";
	import _loggerDestination, { level as _loggerLevel } from "virtual:astro:logger";
	const _astroLogger = _createConsoleLogger({ level: _loggerLevel });
	if (_loggerDestination) _astroLogger.setDestination(_loggerDestination);
	const _runtimeLogger = {
		info: (message) => _astroLogger.info(null, message),
		warn: (message) => _astroLogger.warn(null, message),
		error: (message) => _astroLogger.error(null, message),
	};
`;

/**
 * The client build has no configured destination to reach — and pulling the logger
 * implementation into it just to call `inferRemoteSize()` would be dead weight — so the
 * browser gets a console shim instead.
 */
const CLIENT_RUNTIME_LOGGER_SETUP = `
	const _runtimeLogger = {
		info: (message) => console.info(message),
		warn: (message) => console.warn(message),
		error: (message) => console.error(message),
	};
`;

function isServerEnvironment(environment: vite.Environment): boolean {
	return (
		isAstroServerEnvironment(environment) || environment.name === IMAGE_SERVICE_ENVIRONMENT_NAME
	);
}

// Dev uses the `build` service everywhere, as it's the one that can transform images locally.
function getImageServiceTarget(environment: vite.Environment): 'build' | 'runtime' {
	if (environment.config.command === 'serve') return 'build';
	return environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender ||
		environment.name === IMAGE_SERVICE_ENVIRONMENT_NAME
		? 'build'
		: 'runtime';
}

// Extras are non-enumerable so image services that serialize the config never see them.
function getImageConfigCode(settings: AstroSettings, environment: vite.Environment): string {
	const assetQueryParams = settings.adapter?.client?.assetQueryParams
		? `new URLSearchParams(${JSON.stringify(
				Array.from(settings.adapter.client.assetQueryParams.entries()),
			)})`
		: 'undefined';
	const staticImageConfig: StaticImageConfig = {
		base: settings.config.base,
		assetsPrefix: settings.config.build.assetsPrefix,
		assetsDir: settings.config.build.assets,
	};
	return `
		export const imageConfig = ${JSON.stringify({
			...settings.config.image,
			service: getImageServiceConfig(
				settings.config.image.service,
				getImageServiceTarget(environment),
			),
		})};
		Object.defineProperties(imageConfig, {
			assetQueryParams: { value: ${assetQueryParams}, enumerable: false, configurable: true },
			staticImageConfig: {
				value: ${JSON.stringify(staticImageConfig)},
				enumerable: false,
				configurable: true,
			},
		});
	`;
}

interface Options {
	settings: AstroSettings;
	sync: boolean;
	logger: AstroLogger;
	fs: typeof fsMod;
}

export default function assets({ fs, settings, sync, logger }: Options): vite.Plugin[] {
	let resolvedConfig: vite.ResolvedConfig;
	let shouldEmitFile = false;

	const referencedImages = new Set<string>();
	const sharedImageFiles = new Map<string, Set<string>>();
	const emittedImagesByEnvironment = new WeakMap<vite.Environment, Map<string, string>>();
	const prerenderImageFiles = new Map<string, Set<string>>();
	const api: AssetsPluginApi = {
		markReferenced(fsPath) {
			referencedImages.add(fsPath);
		},
		referencedImages,
		sharedImageFiles,
		prerenderImageFiles,
	};

	const imageComponentPrefix = settings.config.image.responsiveStyles ? 'Responsive' : '';
	return [
		// Expose the components and different utilities from `astro:assets`
		{
			name: 'astro:assets',
			resolveId: {
				filter: {
					id: new RegExp(`^(${VIRTUAL_SERVICE_ID}|${VIRTUAL_MODULE_ID}|${VIRTUAL_GET_IMAGE_ID})$`),
				},
				async handler(id) {
					if (id === VIRTUAL_SERVICE_ID) {
						if (isServerEnvironment(this.environment)) {
							const target = getImageServiceTarget(this.environment);
							return await this.resolve(
								getImageServiceConfig(settings.config.image.service, target).entrypoint,
							);
						}
						return await this.resolve('astro/assets/services/noop');
					}
					if (id === VIRTUAL_MODULE_ID) {
						return RESOLVED_VIRTUAL_MODULE_ID;
					}
					if (id === VIRTUAL_GET_IMAGE_ID) {
						return RESOLVED_VIRTUAL_GET_IMAGE_ID;
					}
				},
			},
			load: {
				filter: {
					id: new RegExp(`^(${RESOLVED_VIRTUAL_MODULE_ID}|${RESOLVED_VIRTUAL_GET_IMAGE_ID})$`),
				},
				handler(id) {
					if (id === RESOLVED_VIRTUAL_GET_IMAGE_ID) {
						// Lightweight module exporting only getImage + imageConfig.
						// No component references (Image, Picture, Font) to avoid TDZ
						// errors when the content runtime and component pages are
						// bundled into the same prerender chunk (see #16036).
						const isServer = isServerEnvironment(this.environment);
						const getImageExport = isServer
							? `${RUNTIME_LOGGER_SETUP}
								import { getImage as getImageInternal } from "astro/assets";
								export const getImage = async (options) => await getImageInternal(options, imageConfig, _runtimeLogger);`
							: `import { AstroError, AstroErrorData } from "astro/errors";
								export const getImage = async () => {
									throw new AstroError(
										AstroErrorData.GetImageNotUsedOnServer.message,
										AstroErrorData.GetImageNotUsedOnServer.hint,
									);
								};`;

						return {
							code: `
								${getImageConfigCode(settings, this.environment)}
								${getImageExport}
							`,
						};
					}
					const isServer = isServerEnvironment(this.environment);
					const getImageExport = isServer
						? `import { getImage as getImageInternal } from "astro/assets";
							export const getImage = async (options) => await getImageInternal(options, imageConfig, _runtimeLogger);`
						: `import { AstroError, AstroErrorData } from "astro/errors";
							export const getImage = async () => {
								throw new AstroError(
									AstroErrorData.GetImageNotUsedOnServer.message,
									AstroErrorData.GetImageNotUsedOnServer.hint,
								);
							};`;

					return {
						code: `
				${isServer ? RUNTIME_LOGGER_SETUP : CLIENT_RUNTIME_LOGGER_SETUP}
				import { getConfiguredImageService as _getConfiguredImageService } from "astro/assets";
				export { isLocalService } from "astro/assets";
				${settings.config.image.responsiveStyles ? `import "${VIRTUAL_IMAGE_STYLES_ID}";` : ''}
					export { default as Image } from "astro/components/${imageComponentPrefix}Image.astro";
					export { default as Picture } from "astro/components/${imageComponentPrefix}Picture.astro";
					import { inferRemoteSize as inferRemoteSizeInternal } from "astro/assets/utils/inferRemoteSize.js";

					export { default as Font } from "astro/components/Font.astro";
					export * from "${RUNTIME_VIRTUAL_MODULE_ID}";

					export const getConfiguredImageService = _getConfiguredImageService;

					export const viteFSConfig = ${JSON.stringify(resolvedConfig.server.fs ?? {})};

					export const safeModulePaths = new Set(${JSON.stringify(
						// @ts-expect-error safeModulePaths is internal to Vite
						Array.from(resolvedConfig.safeModulePaths ?? []),
					)});

					export const fsDenyGlob = ${serializeFsDenyGlob(resolvedConfig.server.fs?.deny ?? [])};

					${getImageConfigCode(settings, this.environment)}
					export const inferRemoteSize = async (url) => {
						const service = await _getConfiguredImageService();
						return service.getRemoteSize?.(url, imageConfig, _runtimeLogger) ?? inferRemoteSizeInternal(url, imageConfig);
					}
					// This is used by the @astrojs/node integration to locate images.
					// The client directory is stored relative to the server directory, or as an
					// absolute file URL when the two share no relative path, so the built
					// output works from any location.
					export const outDirRelative = ${JSON.stringify(
						toRelativeDir(
							resolvedConfig.environments[ASTRO_VITE_ENVIRONMENT_NAMES.ssr].build.outDir,
							pathToDirectoryURL(
								resolvedConfig.environments[ASTRO_VITE_ENVIRONMENT_NAMES.client].build.outDir,
							),
						),
					)};
					export const serverDirName = ${JSON.stringify(
						basename(resolvedConfig.environments[ASTRO_VITE_ENVIRONMENT_NAMES.ssr].build.outDir),
					)};
					${getImageExport}
				`,
					};
				},
			},
			// In build, rewrite paths to ESM imported images in code to their final location
			async renderChunk(code) {
				const assetUrlRE = /__ASTRO_ASSET_IMAGE__([\w$]+)__(?:_(.*?)__)?/g;

				let match;
				let s;
				while ((match = assetUrlRE.exec(code))) {
					s = s || (s = new MagicString(code));
					const [full, hash, postfix = ''] = match;

					const file = this.getFileName(hash);
					const fileExtension = extname(file);
					const pf = getAssetsPrefix(fileExtension, settings.config.build.assetsPrefix);
					const prefix = pf ? appendForwardSlash(pf) : resolvedConfig.base;
					const outputFilepath = prefix + normalizePath(file + postfix);

					s.overwrite(match.index, match.index + full.length, outputFilepath);
				}

				if (s) {
					return {
						code: s.toString(),
						map: resolvedConfig.build.sourcemap ? s.generateMap({ hires: 'boundary' }) : null,
					};
				} else {
					return null;
				}
			},
		},
		// Return a more advanced shape for images imported in ESM
		{
			name: ASSETS_ESM_PLUGIN_NAME,
			enforce: 'pre',
			api,
			config(_, env) {
				shouldEmitFile = env.command === 'build';
			},
			configResolved(viteConfig) {
				resolvedConfig = viteConfig;
			},
			load: {
				filter: {
					id: assetRegex,
				},
				async handler(id) {
					// Content collection images have the astroContentImageFlag query param.
					// Strip it so we can process the image, but remember it so we can avoid
					// creating SVG components (which import from the server runtime and cause
					// circular dependency deadlocks with top-level await).
					const isContentImage = id.includes(CONTENT_IMAGE_FLAG);
					if (isContentImage) {
						id = removeQueryString(id);
					}

					if (id !== removeQueryString(id)) {
						// If our import has any query params, we'll let Vite handle it, nonetheless we'll make sure to not delete it
						// See https://github.com/withastro/astro/issues/8333
						referencedImages.add(removeQueryString(id));
						return;
					}

					// If the requested ID doesn't end with a valid image extension, we'll let Vite handle it
					if (!assetRegexEnds.test(id)) {
						return;
					}

					let handle: string | undefined;
					const fileEmitter = shouldEmitFile
						? (opts: Parameters<typeof this.emitFile>[0]) =>
								(handle = emitClientAsset(this as any, opts))
						: undefined;
					const imageMetadata = await emitImageMetadata(id, fileEmitter);

					if (!imageMetadata) {
						throw new AstroError({
							...AstroErrorData.ImageNotFound,
							message: AstroErrorData.ImageNotFound.message(id),
						});
					}

					if (isContentImage) {
						this.addWatchFile(imageMetadata.fsPath);
					}

					if (handle) {
						let emittedImages = emittedImagesByEnvironment.get(this.environment);
						if (!emittedImages) {
							emittedImages = new Map();
							emittedImagesByEnvironment.set(this.environment, emittedImages);
						}
						emittedImages.set(imageMetadata.fsPath, handle);
					}

					// We can only reliably determine if an image is used on the server, as we need to track its usage throughout the entire build.
					// Since you cannot use image optimization on the client anyway, it's safe to assume that if the user imported
					// an image on the client, it should be present in the final build.
					if (isServerEnvironment(this.environment)) {
						// For SVGs imported directly (not via content collections), create a full
						// component that can be rendered inline. For content collection SVGs, the
						// component is reconstructed later in content/runtime.ts from __svgData
						// embedded in the metadata, avoiding a server-runtime import here that
						// would create a circular dependency when combined with TLA.
						if (id.endsWith('.svg')) {
							const contents = await fs.promises.readFile(imageMetadata.fsPath, {
								encoding: 'utf8',
							});
							// We know that the contents are present, as we only emit this property for SVG files
							return {
								code: await makeSvgComponent(
									imageMetadata,
									contents,
									settings.config.experimental.svgOptimizer,
								),
								meta: {
									astroAsset: {
										fsPath: imageMetadata.fsPath,
										handle,
									},
								},
							};
						}
						// Any image loaded by the SSR environment (on-demand routes, or server islands
						// in static builds) could be reachable at request time without us knowing, so
						// we'll always consider them as referenced.
						const isSSROnlyEnvironment =
							settings.buildOutput === 'server' &&
							this.environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr;
						// The deployed server never reads the source file at request time, so
						// store a project-relative path instead of the build machine's absolute one.
						const fsPath = isSSROnlyEnvironment
							? toRelativeFsPath(settings.config.root, imageMetadata.fsPath)
							: imageMetadata.fsPath;
						if (this.environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr) {
							referencedImages.add(imageMetadata.fsPath);
						}
						// Content-collection SVG: embed parsed SVG data so content/runtime.ts can
						// reconstruct a renderable component without importing from the server runtime
						// (which would recreate the TLA circular-dependency deadlock, see #15575).
						if (id.endsWith('.svg') && isContentImage) {
							const contents = await fs.promises.readFile(imageMetadata.fsPath, {
								encoding: 'utf8',
							});
							const svgData = await parseSvgComponentData(
								imageMetadata,
								contents,
								settings.config.experimental.svgOptimizer,
							);
							const metadataWithSvg = { ...imageMetadata, __svgData: svgData };
							return {
								code: getImageAssetModule(metadataWithSvg, fsPath, !isSSROnlyEnvironment),
								meta: {
									astroAsset: {
										fsPath: imageMetadata.fsPath,
										handle,
										referenced: isSSROnlyEnvironment,
									},
								},
							};
						}
						return {
							code: getImageAssetModule(imageMetadata, fsPath, !isSSROnlyEnvironment),
							meta: {
								astroAsset: {
									fsPath: imageMetadata.fsPath,
									handle,
									referenced: isSSROnlyEnvironment,
									// Reads of `src` are recorded, so the file can be removed when none happen.
									tracked: true,
								},
							},
						};
					} else {
						referencedImages.add(imageMetadata.fsPath);
						return {
							code: `export default ${JSON.stringify(imageMetadata)}`,
							meta: {
								astroAsset: {
									fsPath: imageMetadata.fsPath,
									handle,
									referenced: true,
								},
							},
						};
					}
				},
			},
			generateBundle(_, bundle) {
				const isPrerender = this.environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender;
				if (!isPrerender) {
					// Other environments build after prerender and can emit the same content-hashed
					// file (e.g. client CSS `url()`), which ends up in the same output directory.
					for (const output of Object.values(bundle)) {
						if (output.type === 'asset') prerenderImageFiles.delete(output.fileName);
					}
				}
				// Reconstruct asset tracking from module metadata as well as the per-environment map so
				// persistent bundler caches that skip `load` still populate `referencedImages`,
				// `sharedImageFiles` and `prerenderImageFiles`.
				const emittedImages = new Map(emittedImagesByEnvironment.get(this.environment));
				const trackedImages = new Set<string>();
				for (const id of this.getModuleIds()) {
					const assetMeta = this.getModuleInfo(id)?.meta?.astroAsset as
						| { fsPath?: string; handle?: string; referenced?: boolean; tracked?: boolean }
						| undefined;
					if (assetMeta?.fsPath) {
						if (assetMeta.referenced) {
							referencedImages.add(assetMeta.fsPath);
						}
						if (assetMeta.tracked) {
							trackedImages.add(assetMeta.fsPath);
						}
						if (assetMeta.handle && !emittedImages.has(assetMeta.fsPath)) {
							emittedImages.set(assetMeta.fsPath, assetMeta.handle);
						}
					} else if (assetRegex.test(id)) {
						const withoutContentFlag = id.includes(CONTENT_IMAGE_FLAG) ? removeQueryString(id) : id;
						if (withoutContentFlag !== removeQueryString(withoutContentFlag)) {
							referencedImages.add(removeQueryString(withoutContentFlag));
						}
					}
				}
				if (emittedImages.size === 0) return;
				// The bundler writes source images with identical content to a single file, so an
				// original kept for one source must also be kept for the others.
				// See https://github.com/withastro/astro/issues/18820
				const fsPathsByFileName = new Map<string, Set<string>>();
				for (const [fsPath, handle] of emittedImages) {
					let fileName: string;
					try {
						fileName = this.getFileName(handle);
					} catch {
						continue;
					}
					let fsPaths = fsPathsByFileName.get(fileName);
					if (!fsPaths) {
						fsPaths = new Set();
						fsPathsByFileName.set(fileName, fsPaths);
					}
					fsPaths.add(fsPath);
				}
				// Every environment writes into the same map, so merge with groups recorded by other
				// environments instead of replacing them.
				for (const fsPaths of fsPathsByFileName.values()) {
					if (fsPaths.size < 2) continue;
					const merged = new Set(fsPaths);
					for (const fsPath of fsPaths) {
						for (const shared of sharedImageFiles.get(fsPath) ?? []) merged.add(shared);
					}
					for (const fsPath of merged) {
						sharedImageFiles.set(fsPath, merged);
					}
				}
				if (!isPrerender) return;
				// Files Vite also references from code or CSS (e.g. `url()`) are never candidates
				// for removal, even when the ESM-imported image itself is unused.
				const viteAssets = new Set<string>();
				for (const output of Object.values(bundle)) {
					if (output.type === 'chunk') {
						for (const asset of output.viteMetadata?.importedAssets ?? []) {
							viteAssets.add(asset);
						}
					}
				}
				for (const [fileName, fsPaths] of fsPathsByFileName) {
					if (!(fileName in bundle) || viteAssets.has(fileName)) continue;
					// A file shared with a source whose `src` reads aren't tracked must be kept.
					if (![...fsPaths].every((fsPath) => trackedImages.has(fsPath))) continue;
					prerenderImageFiles.set(fileName, fsPaths);
				}
			},
		},
		fontsPlugin({ settings, sync, logger }),
		{
			name: 'astro:image-styles',
			resolveId: {
				filter: {
					id: new RegExp(`^${VIRTUAL_IMAGE_STYLES_ID}$`),
				},
				handler(id) {
					if (id === VIRTUAL_IMAGE_STYLES_ID) {
						return RESOLVED_VIRTUAL_IMAGE_STYLES_ID;
					}
				},
			},
			load: {
				filter: {
					id: new RegExp(`^${RESOLVED_VIRTUAL_IMAGE_STYLES_ID}$`),
				},
				async handler(id) {
					if (id === RESOLVED_VIRTUAL_IMAGE_STYLES_ID) {
						const { generateImageStylesCSS } = await import('./utils/generateImageStylesCSS.js');
						const css = generateImageStylesCSS(
							settings.config.image.objectFit,
							settings.config.image.objectPosition,
						);
						return { code: css };
					}
				},
			},
		},
	];
}

// Precompile the denies patterns to avoid using a CJS package in the runtime
function serializeFsDenyGlob(denyPatterns: string[]): string {
	// Replicate the same pattern transformation that Vite does internally:
	// https://github.com/vitejs/vite/blob/e6156f71f0e21f4068941b63bcc17b0e9b0a7455/packages/vite/src/node/config.ts#L1931
	const expandedPatterns = denyPatterns.map((pattern) =>
		pattern.includes('/') ? pattern : `**/${pattern}`,
	);

	const regexes = expandedPatterns.map((pattern) =>
		picomatch.makeRe(pattern, {
			matchBase: false,
			nocase: true,
			dot: true,
		}),
	);

	// Serialize the regexes as a function that tests a path against all patterns
	const serializedRegexes = regexes.map((re) => re.toString()).join(', ');
	return `(function() {
		const regexes = [${serializedRegexes}];
		return function fsDenyGlob(testPath) {
			return regexes.some(re => re.test(testPath));
		};
	})()`;
}
