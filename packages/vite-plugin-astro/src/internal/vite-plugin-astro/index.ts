import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type * as vite from 'vite';
import { defaultClientConditions, defaultServerConditions, normalizePath } from 'vite';
import type { CompileConfig } from '../core/compile/index.js';
import {
	type FileInfoConfig,
	normalizeFilename,
	specialQueriesRE,
} from '../vite-plugin-utils/index.js';
import { type CompileAstroResult, compileAstro } from './compile.js';
import { type HmrLogger, handleHotUpdate } from './hmr.js';
import { parseAstroRequest } from '../../vite-plugin-astro/query.js';
import type {
	AstroComponent,
	PluginMetadata as AstroPluginMetadata,
	CompileMetadata,
} from './types.js';
import { loadId } from '../../vite-plugin-astro/utils.js';

export { getAstroMetadata } from './metadata.js';
export type { AstroPluginMetadata };

/** The project configuration the `.astro` compile plugin reads. `AstroConfig` satisfies it. */
export interface AstroCompileConfig extends CompileConfig, FileInfoConfig {
	publicDir: URL;
}

export interface AstroCompilePluginOptions {
	/**
	 * Project configuration. Compile metadata is shared between builds that use the same object.
	 */
	config: AstroCompileConfig;
	logger: HmrLogger;
	/**
	 * Whether the user enabled the dev toolbar in their preferences. Source file annotations are
	 * only emitted when this and `config.devToolbar.enabled` are true.
	 */
	toolbarEnabled: () => boolean | Promise<boolean>;
	/** See `CompileProps.internalURL`. */
	internalURL?: string;
	/** See `CompileProps.transitionsAnimationURL`. */
	transitionsAnimationURL?: string;
	/**
	 * Whether builds emit component ids and island component paths relative to the project root.
	 * See `CompileProps.rootRelativeIds`.
	 *
	 * @default true
	 */
	rootRelativeIds?: boolean;
}

const astroFileToCompileMetadataWeakMap = new WeakMap<
	AstroCompileConfig,
	Map<string, CompileMetadata>
>();

/**
 * Rewrites the component paths the compiler embedded in the transformed code (the
 * `client:component-path` / `server:component-path` props) so they match the relativized
 * manifest keys. The returned metadata keeps absolute paths because it keys build-time module
 * graph lookups, such as the incremental build's client dependency hashing.
 */
function relativizeComponentPaths(transformResult: CompileAstroResult, root: URL): string {
	const normalizedRoot = normalizePath(fileURLToPath(root));
	const relativize = (resolvedPath: string) => {
		const normalized = normalizePath(resolvedPath);
		return normalized.startsWith(normalizedRoot)
			? normalized.slice(normalizedRoot.length - 1)
			: resolvedPath;
	};

	let code = transformResult.code;
	for (const component of [
		...transformResult.hydratedComponents,
		...transformResult.clientOnlyComponents,
		...transformResult.serverComponents,
	]) {
		const resolvedPath = relativize(component.resolvedPath);
		if (resolvedPath !== component.resolvedPath) {
			code = code.replaceAll(JSON.stringify(component.resolvedPath), JSON.stringify(resolvedPath));
		}
	}
	return code;
}

/** Transform .astro files for Vite */
export default function astro({
	config,
	logger,
	toolbarEnabled: getToolbarEnabled,
	internalURL,
	transitionsAnimationURL,
	rootRelativeIds = true,
}: AstroCompilePluginOptions): vite.Plugin[] {
	let server: vite.ViteDevServer | undefined;
	let compile: (
		code: string,
		filename: string,
		inlineComponentAssets?: boolean,
	) => Promise<CompileAstroResult>;
	// Each Astro file has its own compile metadata so that its scripts and styles virtual module
	// can retrieve their code from here.
	// NOTE: We need to initialize a map here and in `buildStart` because our unit tests don't
	// call `buildStart` (test bug)
	let astroFileToCompileMetadata = new Map<string, CompileMetadata>();

	// Whether a root-relative `<script src>` points at a file in `publicDir`, which cannot be bundled.
	// `config` may be filled in after the plugin is created, so read it on use.
	const isPublicFile = (src: string) => {
		const pathname = src.replace(/[?#].*$/, '').slice(1);
		return pathname !== '' && fs.existsSync(new URL(pathname, config.publicDir));
	};
	const notAstroComponent = (component: AstroComponent) =>
		!component.resolvedPath.endsWith('.astro');

	return [
		{
			name: 'astro:build:css-hmr',
			enforce: 'pre',
			applyToEnvironment(environment) {
				return environment.config.consumer === 'client';
			},
			transform: {
				filter: {
					id: {
						include: [/(?:\?|&)astro(?:&|=|$)/],
						// ignore astro file sub-requests, e.g. Foo.astro?astro&type=script&index=0&lang.ts
						exclude: [specialQueriesRE],
					},
				},
				async handler(_source, id) {
					const parsedId = parseAstroRequest(id);
					// Special edge case handling for Vite 6 beta, the style dependencies need to be registered here to take effect
					// TODO: Remove this when Vite fixes it (https://github.com/vitejs/vite/pull/18103)
					const astroFilename = normalizePath(normalizeFilename(parsedId.filename, config.root));
					const compileMetadata = astroFileToCompileMetadata.get(astroFilename);
					if (compileMetadata && parsedId.query.type === 'style' && parsedId.query.index != null) {
						const result = compileMetadata.css[parsedId.query.index];

						// Register dependencies from preprocessing this style
						result.dependencies?.forEach((dep) => this.addWatchFile(dep));
					}
				},
			},
		},
		{
			name: 'astro:build',
			enforce: 'pre', // run transforms before other plugins can
			config: {
				// After the `config` hooks of framework plugins, which set the filters read here.
				order: 'post',
				handler(userConfig) {
					const oxc = userConfig.oxc;
					// A JSX refresh filter (set by `@vitejs/plugin-react` to its `include`/`exclude`) matches
					// `Foo.astro?astro&type=script&index=0&lang.ts` by its `.ts` ending, and Vite's OXC plugin
					// then parses every id it matches whose path is not a JS file as JavaScript, which fails on
					// TypeScript. Without a filter, adding an exclude would create one that matches every id.
					if (!oxc || (!oxc.jsxRefreshInclude && !oxc.jsxRefreshExclude)) return;
					return { oxc: { jsxRefreshExclude: [/\.astro(?:\?|$)/] } };
				},
			},
			async configEnvironment(name, viteConfig, opts) {
				viteConfig.resolve ??= {};
				// Emulate Vite default fallback for `resolve.conditions` if not set
				if (viteConfig.resolve.conditions == null) {
					if (viteConfig.consumer === 'client' || name === 'client' || opts.isSsrTargetWebworker) {
						viteConfig.resolve.conditions = [...defaultClientConditions];
					} else {
						viteConfig.resolve.conditions = [...defaultServerConditions];
					}
				}
				// `configEnvironment` can run again on dev server restart with the
				// resolved `conditions` carried over, so only add `astro` if missing to
				// avoid a duplicate that changes the optimizeDeps config hash.
				if (!viteConfig.resolve.conditions.includes('astro')) {
					viteConfig.resolve.conditions.push('astro');
				}
			},
			async configResolved(viteConfig) {
				const toolbarEnabled = await getToolbarEnabled();
				// Initialize `compile` function to simplify usage later
				compile = (code, filename, inlineComponentAssets) => {
					return compileAstro({
						compileProps: {
							astroConfig: config,
							viteConfig,
							toolbarEnabled,
							filename,
							source: code,
							inlineComponentAssets,
							internalURL,
							transitionsAnimationURL,
							rootRelativeIds,
						},
						astroFileToCompileMetadata,
					});
				};
			},
			configureServer(_server) {
				server = _server;
				// Make sure deleted files are removed from the compile metadata to save memory
				server.watcher.on('unlink', (filename) => {
					astroFileToCompileMetadata.delete(filename);
				});
			},
			buildStart() {
				astroFileToCompileMetadata = new Map();

				// Share the `astroFileToCompileMetadata` across the same Astro config as Astro performs
				// multiple builds and its hoisted scripts analyzer requires the compile metadata from
				// previous builds. Ideally this should not be needed when we refactor hoisted scripts analysis.
				if (astroFileToCompileMetadataWeakMap.has(config)) {
					astroFileToCompileMetadata = astroFileToCompileMetadataWeakMap.get(config)!;
				} else {
					astroFileToCompileMetadataWeakMap.set(config, astroFileToCompileMetadata);
				}
			},
			load: {
				filter: {
					id: /(?:\?|&)astro(?:&|=|$)/,
				},
				async handler(id) {
					const parsedId = parseAstroRequest(id);
					const query = parsedId.query;

					// Astro scripts and styles virtual module code comes from the main Astro compilation
					// through the metadata from `astroFileToCompileMetadata`. It should always exist as Astro
					// modules are compiled first, then its virtual modules.
					const filename = normalizePath(normalizeFilename(parsedId.filename, config.root));
					this.addWatchFile(filename);
					let compileMetadata = astroFileToCompileMetadata.get(filename);
					if (!compileMetadata) {
						// In dev, the virtual module may have been invalidated independently of the parent.
						// In build, a persistent bundler cache may skip `transform` on the parent `.astro`
						// module before its virtual style/script modules are loaded. Recompile the parent
						// module to populate `astroFileToCompileMetadata`.
						const code = server
							? await loadId(server.pluginContainer, filename)
							: await fs.promises.readFile(filename, 'utf-8').catch(() => null);
						if (code != null) await compile(code, filename);

						compileMetadata = astroFileToCompileMetadata.get(filename);
					}
					// If the metadata still doesn't exist, that means the virtual modules are somehow compiled first,
					// throw an error and we should investigate it.
					if (!compileMetadata) {
						throw new Error(
							`No cached compile metadata found for "${id}". The main Astro module "${filename}" should have ` +
								`compiled and filled the metadata first, before its virtual modules can be requested.`,
						);
					}

					switch (query.type) {
						case 'style': {
							if (typeof query.index === 'undefined') {
								throw new Error(`Requests for Astro CSS must include an index.`);
							}

							const result = compileMetadata.css[query.index];
							if (!result) {
								throw new Error(`No Astro CSS at index ${query.index}`);
							}

							// Register dependencies from preprocessing this style
							result.dependencies?.forEach((dep) => this.addWatchFile(dep));

							return {
								code: result.code,
								// `vite.cssScopeTo` is a Vite feature that allows this CSS to be treeshaken
								// if the Astro component's default export is not used. Unscoped requests come
								// from builds where the component itself is never imported, such as the
								// client build that emits a server-rendered component's stylesheets.
								meta:
									result.isGlobal || query.astroUnscoped
										? undefined
										: {
												vite: {
													cssScopeTo: [filename, 'default'],
												},
											},
							};
						}
						case 'script': {
							if (typeof query.index === 'undefined') {
								throw new Error(`Requests for scripts must include an index`);
							}
							// SSR script only exists to make them appear in the module graph.
							if (this.environment.config.consumer === 'server') {
								return {
									code: `/* client script, empty in SSR: ${id} */`,
									moduleType: 'ts',
								};
							}

							const script = compileMetadata.scripts[query.index];
							if (!script) {
								throw new Error(`No script at index ${query.index}`);
							}

							if (script.type === 'external') {
								const src = script.src!;
								if (src.startsWith('/') && isPublicFile(src)) {
									const publicDir =
										config.publicDir.pathname.replace(/\/$/, '').split('/').pop() + '/';
									throw new Error(
										`\n\n<script src="${src}"> references an asset in the "${publicDir}" directory. Please add the "is:inline" directive to keep this asset from being bundled.\n\nFile: ${id}`,
									);
								}
							}

							const result: vite.Rolldown.SourceDescription = {
								code: '',
								moduleType: 'ts',
								meta: {
									vite: {
										lang: 'ts',
									},
								},
							};

							switch (script.type) {
								case 'inline': {
									result.code = script.code ?? '';
									break;
								}
								case 'external': {
									result.code = `import "${script.src}"`;
									break;
								}
							}

							return result;
						}
						case 'custom':
						case 'template':
						case undefined:
						default:
							return null;
					}
				},
			},
			transform: {
				filter: {
					id: {
						include: [/\.astro$/, /\.astro\?/],
						// ignore astro file sub-requests, e.g. Foo.astro?astro&type=script&index=0&lang.ts
						exclude: [specialQueriesRE, /(?:\?|&)astro(?:&|=|$)/],
					},
				},
				async handler(source, id) {
					const parsedId = parseAstroRequest(id);

					if (!parsedId.filename.endsWith('.astro')) {
						return;
					}

					const filename = normalizePath(parsedId.filename);

					// If an Astro component is imported in code used on the client, we return an empty
					// module so that Vite doesn’t bundle the server-side Astro code for the client.
					if (this.environment.config.consumer === 'client') {
						// Serialized so that quotes or backslashes in the module ID can't end the string early.
						const message = JSON.stringify(
							`Astro components cannot be used in the browser.\nTried to render "${filename}".`,
						);
						return {
							code: `export default import.meta.env.DEV
									? () => {
											throw new Error(${message});
										}
									: {};`,
							moduleType: 'ts',
							meta: { vite: { lang: 'ts' } },
						};
					}

					const transformResult = await compile(source, filename, parsedId.query.container);
					if (parsedId.query.container) {
						for (const style of transformResult.css) {
							style.dependencies?.forEach((dependency) => this.addWatchFile(dependency));
						}
					}

					if (rootRelativeIds && this.environment.config.command === 'build') {
						// Shortening the embedded component paths in place shifts columns on those
						// lines; the compiler's sourcemap is returned unchanged.
						transformResult.code = relativizeComponentPaths(transformResult, config.root);
					}

					const astroMetadata: AstroPluginMetadata['astro'] = {
						// Remove Astro components that have been mistakenly given client directives
						// We'll warn the user about this later, but for now we'll prevent them from breaking the build
						clientOnlyComponents: transformResult.clientOnlyComponents.filter(notAstroComponent),
						hydratedComponents: transformResult.hydratedComponents.filter(notAstroComponent),
						serverComponents: transformResult.serverComponents,
						scripts: transformResult.scripts,
						containsHead: transformResult.containsHead,
						propagation: transformResult.propagation ? 'self' : 'none',
						pageOptions: {},
					};

					return {
						code: transformResult.code,
						map: transformResult.map,
						moduleType: 'ts',
						meta: {
							astro: astroMetadata,
							vite: {
								// Setting this vite metadata to `ts` causes Vite to resolve .js
								// extensions to .ts files.
								lang: 'ts',
							},
						},
					};
				},
			},
			async handleHotUpdate(ctx) {
				return handleHotUpdate(ctx, { logger, compile, astroFileToCompileMetadata });
			},
		},
		{
			name: 'astro:build:normal',
			// If Vite resolver can't resolve the Astro request, it's likely a virtual Astro file, fallback here instead
			resolveId: {
				filter: {
					id: /(?:\?|&)astro(?:&|=|$)/,
				},
				handler(id) {
					return id;
				},
			},
		},
	];
}
