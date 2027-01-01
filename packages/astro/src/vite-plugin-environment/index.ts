import type * as vite from 'vite';
import type { AstroSettings } from '../types/astro.js';
import type { CrawlFrameworkPkgsResult } from 'vitefu';
import type { EnvironmentOptions } from 'vite';
import { ASTRO_VITE_ENVIRONMENT_NAMES } from '../core/constants.js';
import { convertPathToPattern } from 'tinyglobby';
import { fileURLToPath } from 'node:url';
import { rolldownAstroClientScanPlugin } from './rolldown-plugin-astro-scan.js';

// These specifiers are usually dependencies written in CJS, but loaded through Vite's transform
// pipeline, which Vite doesn't support in development time. This hardcoded list temporarily
// fixes things until Vite can properly handle them, or when they support ESM.
const ONLY_DEV_EXTERNAL = [
	// Imported by `@astrojs/prism` which exposes `<Prism/>` that is processed by Vite
	'prismjs/components/index.js',
	// Imported by `astro/assets` -> `packages/astro/src/core/logger/core.ts`
	'string-width',
];

const ALWAYS_NOEXTERNAL = [
	// This is only because Vite's native ESM doesn't resolve "exports" correctly.
	'astro',
	// Vite fails on nested `.astro` imports without bundling
	'astro/components',
	// Handle recommended nanostores. Only @nanostores/preact is required from our testing!
	// Full explanation and related bug report: https://github.com/withastro/astro/pull/3667
	'@nanostores/preact',
	// fontsource packages are CSS that need to be processed
	'@fontsource/*',
	// Must be bundled so the prerender output resolves Astro's own copy, not an
	// older hoisted version from another dependency. See https://github.com/withastro/astro/issues/17508
	'neotraverse',
];

interface Payload {
	command: 'dev' | 'build';
	settings: AstroSettings;
	astroPkgsConfig: CrawlFrameworkPkgsResult;
}
/**
 * This plugin is responsible of setting up the environments of the vite server, such as
 * dependencies, SSR, etc.
 *
 */
export function vitePluginEnvironment({
	command,
	settings,
	astroPkgsConfig,
}: Payload): vite.Plugin {
	const srcDirPattern = convertPathToPattern(fileURLToPath(settings.config.srcDir));

	return {
		name: 'astro:environment',
		configEnvironment(environmentName, _options): EnvironmentOptions {
			const finalEnvironmentOptions: EnvironmentOptions = {
				optimizeDeps: {
					include: [],
					exclude: [],
				},
				resolve: {
					// Astro imports in third-party packages should use the same version as root
					dedupe: ['astro'],
				},
			};
			if (
				environmentName === ASTRO_VITE_ENVIRONMENT_NAMES.ssr ||
				environmentName === ASTRO_VITE_ENVIRONMENT_NAMES.astro ||
				environmentName === ASTRO_VITE_ENVIRONMENT_NAMES.prerender ||
				environmentName === ASTRO_VITE_ENVIRONMENT_NAMES.client
			) {
				if (_options.resolve?.noExternal !== true) {
					finalEnvironmentOptions.resolve!.noExternal = [
						...ALWAYS_NOEXTERNAL,
						...astroPkgsConfig.ssr.noExternal,
					];
					finalEnvironmentOptions.resolve!.external = [
						...(command === 'dev' ? ONLY_DEV_EXTERNAL : []),
						...astroPkgsConfig.ssr.external,
					];
				}

				if (_options.optimizeDeps?.noDiscovery === false) {
					finalEnvironmentOptions.optimizeDeps = {
						// Server modules must be scanned before a request starts because late dependency
						// optimization reloads workerd modules during the request.
						// https://github.com/withastro/astro/issues/18130
						entries: [`${srcDirPattern}**/*.{ts,js,mjs,mts,jsx,tsx,vue,svelte,html,astro,mdx}`],
						// Vite does not classify .mts files as scannable unless the extension is explicit.
						extensions: ['.mts'],
						include: [],
						exclude: [],
					};
				}
			}

			if (environmentName === ASTRO_VITE_ENVIRONMENT_NAMES.client) {
				finalEnvironmentOptions.optimizeDeps = {
					include: [
						// For the dev toolbar
						'astro > html-escaper',
						'astro/runtime/client/dev-toolbar/entrypoint.js',
					],
					exclude: [
						'astro:*',
						'virtual:astro:*',
						'astro/virtual-modules/prefetch.js',
						// Vite matches exclude entries exactly rather than as globs, so the
						// dev toolbar entrypoint's virtual import needs its exact ID. Without
						// it, resolvers that fail hard on unknown bare specifiers (Yarn PnP)
						// break the client dependency optimization.
						'astro:toolbar:internal',
					],
					// .astro files can't be rendered on the client, but Vite's dep
					// scanner extracts their <script> tags to discover client-side
					// imports. Without .astro here, deps reachable only through
					// <script> (e.g. workspace packages and their transitive deps)
					// are missed during the initial scan, causing late re-optimization
					// that 504s already-served modules like the dev toolbar.
					entries: [`${srcDirPattern}**/*.{jsx,tsx,vue,svelte,html,astro,mdx}`],
					rolldownOptions: {
						plugins: [rolldownAstroClientScanPlugin()],
					},
				};
			}

			return finalEnvironmentOptions;
		},
	};
}
