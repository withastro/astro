import {
	normalizePath,
	type BuildEnvironment,
	type ConfigEnv,
	type DevEnvironment,
	type Plugin as VitePlugin,
} from 'vite';
import type { AstroPluginMetadata } from '@astrojs/vite-plugin-astro/_internal/vite-plugin-astro/index.js';
import { ASTRO_VITE_ENVIRONMENT_NAMES } from '../constants.js';
import { AstroError, AstroErrorData } from '@astrojs/runtime/_internal/core/errors/index.js';
import type { ServerIslandsState } from './shared-state.js';

export const SERVER_ISLAND_MANIFEST = 'virtual:astro:server-island-manifest';
export const RESOLVED_SERVER_ISLAND_MANIFEST = '\0' + SERVER_ISLAND_MANIFEST;

const serverIslandPlaceholderMap = "'$$server-islands-map$$'";
const serverIslandPlaceholderNameMap = "'$$server-islands-name-map$$'";
export const SERVER_ISLAND_MAP_MARKER = '$$server-islands-map$$';
// Backtick included: Rolldown's minifier may rewrite string literals as template literals.
const serverIslandMapReplaceExp = /['"`]\$\$server-islands-map\$\$['"`]/g;
const serverIslandNameMapReplaceExp = /['"`]\$\$server-islands-name-map\$\$['"`]/g;

export interface ServerIslandsPluginOptions {
	serverIslandsState: ServerIslandsState;
	/** Whether the project renders on demand in production; server islands require it. */
	canRenderOnDemand: () => boolean;
}

function withTrailingSlash(path: string): string {
	return path.endsWith('/') ? path : path + '/';
}

export function vitePluginServerIslands({
	serverIslandsState,
	canRenderOnDemand,
}: ServerIslandsPluginOptions): VitePlugin {
	let command: ConfigEnv['command'] = 'serve';
	let serverEnvironments: DevEnvironment[] = [];

	function ensureServerIslandReferenceIds(ctx: {
		emitFile: (file: { type: 'chunk'; id: string; importer?: string; name?: string }) => string;
	}) {
		for (const [resolvedPath, island] of serverIslandsState.getDiscoveredIslandEntries()) {
			if (serverIslandsState.hasReferenceId(resolvedPath)) continue;
			const referenceId = ctx.emitFile({
				type: 'chunk',
				id: island.specifier,
				importer: island.importer,
				name: island.islandName,
			});
			serverIslandsState.setReferenceId(resolvedPath, referenceId);
		}
	}

	return {
		name: 'astro:server-islands',
		enforce: 'post',
		api: {
			hasServerIslands(): boolean {
				return serverIslandsState.hasIslands();
			},
		},
		config(_config, { command: _command }) {
			command = _command;
		},
		buildStart() {
			if (command !== 'build' || this.environment?.name !== ASTRO_VITE_ENVIRONMENT_NAMES.ssr) {
				return;
			}

			ensureServerIslandReferenceIds(this);
		},
		configureServer(server) {
			// Collect all server-side environments that might cache the manifest module.
			// With adapters like Cloudflare that use a separate `prerender` environment,
			// we need to invalidate the manifest in all of them, not just `ssr`.
			serverEnvironments = [];
			for (const name of [
				ASTRO_VITE_ENVIRONMENT_NAMES.ssr,
				ASTRO_VITE_ENVIRONMENT_NAMES.prerender,
				ASTRO_VITE_ENVIRONMENT_NAMES.astro,
			]) {
				const env = server.environments[name];
				if (env) {
					serverEnvironments.push(env);
				}
			}
		},
		resolveId: {
			filter: {
				id: new RegExp(`^${SERVER_ISLAND_MANIFEST}$`),
			},
			handler() {
				return RESOLVED_SERVER_ISLAND_MANIFEST;
			},
		},
		load: {
			filter: {
				id: new RegExp(`^${RESOLVED_SERVER_ISLAND_MANIFEST}$`),
			},
			handler() {
				return {
					code: `export const serverIslandMap = ${serverIslandPlaceholderMap};\n\nexport const serverIslandNameMap = ${serverIslandPlaceholderNameMap};`,
				};
			},
		},

		transform: {
			filter: {
				id: {
					include: [/\.(astro|mdx)$/, new RegExp(`^${RESOLVED_SERVER_ISLAND_MANIFEST}$`)],
				},
				// Skip `.astro` and `.mdx` modules that do not contain a server island directive so
				// they bypass this hook (and its `getModuleInfo` lookup) completely.
				code: {
					include: [/server:component-directive|\$\$server-islands-map\$\$/],
				},
			},
			async handler(_code, id) {
				const info = this.getModuleInfo(id);
				const astro = info ? (info.meta.astro as AstroPluginMetadata['astro']) : undefined;
				const isBuildSsr =
					command === 'build' && this.environment?.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr;

				if (astro) {
					// Match the root-relative paths used in the compiled output.
					const normalizedRoot =
						command === 'build' ? withTrailingSlash(normalizePath(this.environment.config.root)) : undefined;
					const normalizeResolved = (p: string) => {
						if (normalizedRoot && p.startsWith(normalizedRoot)) {
							return p.slice(normalizedRoot.length - 1);
						}
						return p;
					};

					for (const comp of astro.serverComponents) {
						if (!canRenderOnDemand()) {
							throw new AstroError(AstroErrorData.NoAdapterInstalledServerIslands);
						}

						const resolvedPath = normalizeResolved(comp.resolvedPath);
						const island = serverIslandsState.discover({
							resolvedPath,
							localName: comp.localName,
							specifier: comp.specifier ?? comp.resolvedPath,
							importer: id,
						});

						if (isBuildSsr && !serverIslandsState.hasReferenceId(resolvedPath)) {
							const referenceId = this.emitFile({
								type: 'chunk',
								id: island.specifier,
								importer: island.importer,
								name: island.islandName,
							});
							serverIslandsState.setReferenceId(resolvedPath, referenceId);
						}
					}
				}

				if (serverIslandsState.hasIslands()) {
					for (const env of serverEnvironments) {
						const mod = env.moduleGraph.getModuleById(RESOLVED_SERVER_ISLAND_MANIFEST);
						// Clear only the transform result so the next dynamic import()
						// re-runs load/transform. A full invalidateModule() would cascade
						// to all importers, which in pre-bundled environments (e.g.
						// Cloudflare) includes the entire SSR module graph — causing
						// concurrent requests to observe partially-initialized modules.
						// See https://github.com/withastro/astro/issues/18132
						if (mod?.transformResult) {
							const etag = mod.transformResult.etag;
							if (etag) env.moduleGraph.etagToModuleMap.delete(etag);
							mod.transformResult = null;
						}
					}
				}

				if (id === RESOLVED_SERVER_ISLAND_MANIFEST) {
					if (command === 'build') {
						if (serverIslandsState.hasIslands() && !canRenderOnDemand()) {
							throw new AstroError(AstroErrorData.NoAdapterInstalledServerIslands);
						}
					}

					if (command !== 'build' && serverIslandsState.hasIslands()) {
						const mapSource = serverIslandsState.createImportMapSourceFromDiscovered(
							(fileName) => fileName,
						);
						const nameMapSource = serverIslandsState.createNameMapSource();

						return {
							code: `
						export const serverIslandMap = ${mapSource};

						export const serverIslandNameMap = ${nameMapSource};
						`,
						};
					}
				}
			},
		},

		renderChunk(code, chunk) {
			if (!code.includes(SERVER_ISLAND_MAP_MARKER)) return;
			// This plugin's own source also contains the marker and can be bundled into user
			// output (e.g. via `getViteConfig` in `astro/config`), so only rewrite the manifest.
			// See https://github.com/withastro/astro/issues/18364
			if (!chunk.moduleIds.includes(RESOLVED_SERVER_ISLAND_MANIFEST)) return;

			if (command === 'build') {
				const envName = this.environment?.name;
				let mapSource: string;

				if (envName === ASTRO_VITE_ENVIRONMENT_NAMES.ssr) {
					const isRelativeChunk = !chunk.isEntry;
					const dots = isRelativeChunk ? '..' : '.';

					mapSource = serverIslandsState.createImportMapSourceFromReferences(
						(referenceId) => this.getFileName(referenceId),
						(fileName) => `${dots}/${fileName}`,
					);
				} else {
					mapSource = serverIslandsState.createImportMapSourceFromDiscovered(
						(fileName) => fileName,
					);
				}

				const nameMapSource = serverIslandsState.createNameMapSource();

				return {
					code: code
						.replace(serverIslandMapReplaceExp, mapSource)
						.replace(serverIslandNameMapReplaceExp, nameMapSource),
					map: null,
				};
			}

			return {
				code: code
					.replace(serverIslandMapReplaceExp, 'new Map();')
					.replace(serverIslandNameMapReplaceExp, 'new Map()'),
				map: null,
			};
		},
	};
}

/**
 * Checks if the prerender environment discovered any server islands during the build.
 * This encapsulates the logic of finding the server islands plugin and querying its state.
 */
export function hasServerIslands(environment: BuildEnvironment): boolean {
	const plugins = environment.config.plugins ?? [];
	const serverIslandsPlugin = plugins.find((p) => p.name === 'astro:server-islands');
	return (
		typeof serverIslandsPlugin?.api?.hasServerIslands === 'function' &&
		serverIslandsPlugin.api.hasServerIslands()
	);
}
