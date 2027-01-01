import fs from 'node:fs';
import type { EnvironmentOptions, Plugin } from 'vite';
import type * as vite from 'vite';
import { ASTRO_VITE_ENVIRONMENT_NAMES } from '../constants.js';
import {
	getHandles,
	getServerHandles,
	resetHandles,
	resetServerHandles,
} from '../../assets/utils/assets.js';
import { pathToDirectoryURL } from './common.js';
import { getOrCreateSSRAssets, type BuildInternals } from './internal.js';

/**
 * Vite plugin that tracks emitted assets.
 * This plugin coordinates with emitClientAsset() to track which assets should
 * be moved to the client directory. The resolved filenames are stored in
 * BuildInternals.ssrAssetsPerEnvironment during generateBundle. Assets emitted
 * with emitServerAsset() are kept out of that set, so they stay in the server
 * output.
 */
export function vitePluginSSRAssets(internals: BuildInternals): Plugin {
	// Environments where the manifest exists only because Astro enabled it, so it can be removed after the build.
	const astroManifestEnvironments = new Set<string>();
	return {
		name: 'astro:ssr-assets',

		applyToEnvironment(environment) {
			return (
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.client ||
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr ||
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender
			);
		},

		configEnvironment(name, config): EnvironmentOptions | undefined {
			// Enable manifest generation for SSR and prerender environments
			// so we can read CSS files from the manifest
			if (
				name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr ||
				name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender
			) {
				if (config.build?.manifest !== true) {
					astroManifestEnvironments.add(name);
				}
				return {
					build: {
						manifest: true,
					},
				};
			}
		},

		buildStart: {
			order: 'pre',
			handler() {
				resetHandles(this.environment);
				if (this.environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr) {
					resetServerHandles(this.environment);
					internals.serverOnlyAssets.clear();
				}
			},
		},

		generateBundle() {
			const env = this.environment;
			const handles = new Set(getHandles(env));
			// Also collect handles stored in module metadata so persistent bundler caches that skip
			// `load` still surface emitted client assets.
			for (const id of this.getModuleIds()) {
				const handle = this.getModuleInfo(id)?.meta?.astroAsset?.handle;
				if (typeof handle === 'string') {
					handles.add(handle);
				}
			}
			const filenames = getOrCreateSSRAssets(internals, env.name);

			// Resolve handles to filenames and store in internals
			for (const handle of handles) {
				try {
					const filename = this.getFileName(handle);
					filenames.add(filename);
				} catch {
					// Handle may be invalid if emitFile failed, skip it
				}
			}

			// Server-only assets only exist in the SSR output: the prerender output
			// directory is removed after the build, and client assets are public.
			if (env.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr) {
				for (const handle of getServerHandles(env)) {
					try {
						internals.serverOnlyAssets.add(this.getFileName(handle));
					} catch {
						// Handle may be invalid if emitFile failed, skip it
					}
				}
			}
		},

		writeBundle: {
			sequential: true,
			order: 'post',
			async handler() {
				const env = this.environment;

				// Add CSS and assets from manifest (these are always client assets)
				// Must be done in writeBundle because the manifest is written during the bundle write phase
				const manifestDir = pathToDirectoryURL(env.config.build.outDir);
				if (astroManifestEnvironments.has(env.name)) {
					internals.astroViteManifestDirectories.add(manifestDir.href);
				}
				const manifest = loadViteManifest(manifestDir);
				if (manifest) {
					const manifestAssets = collectAssetsFromManifest(manifest);
					if (manifestAssets.size > 0) {
						// Append manifest assets to internals.ssrAssetsPerEnvironment for this environment
						const filenames = getOrCreateSSRAssets(internals, env.name);
						for (const asset of manifestAssets) {
							filenames.add(asset);
						}
					}
				}

				// Server-only assets stay in the server output, however they are referenced
				if (env.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr && internals.serverOnlyAssets.size > 0) {
					const filenames = getOrCreateSSRAssets(internals, env.name);
					for (const filename of internals.serverOnlyAssets) {
						filenames.delete(filename);
					}
				}
			},
		},
	};
}

/**
 * Loads a Vite manifest from a directory if it exists.
 */
function loadViteManifest(directory: URL): vite.Manifest | null {
	const manifestPath = new URL('.vite/manifest.json', directory);
	if (!fs.existsSync(manifestPath)) {
		return null;
	}
	const contents = fs.readFileSync(manifestPath, 'utf-8');
	return JSON.parse(contents) as vite.Manifest;
}

/**
 * Collects client asset filenames from a Vite manifest.
 * This includes CSS files and other assets (fonts, images) that need to be
 * moved to the client directory.
 */
function collectAssetsFromManifest(manifest: vite.Manifest): Set<string> {
	const assets = new Set<string>();
	for (const chunk of Object.values(manifest)) {
		// Add CSS files listed in the css array
		if (chunk.css) {
			for (const css of chunk.css) {
				assets.add(css);
			}
		}
		// Add assets (fonts, images referenced from CSS, etc.)
		if (chunk.assets) {
			for (const asset of chunk.assets) {
				assets.add(asset);
			}
		}
		// Add CSS files that are the primary output of a chunk
		// This happens when a JS module only imports CSS and has no JS output
		if (chunk.file.endsWith('.css')) {
			assets.add(chunk.file);
		}
	}
	return assets;
}

/**
 * Deletes `.vite/manifest.json` from each directory, then removes the `.vite` folder
 * if nothing else is left in it.
 */
export async function removeViteManifestDirectories(directories: Iterable<URL>): Promise<void> {
	const viteFolders = new Set(
		Array.from(directories, (directory) => new URL('.vite/', directory).href),
	);
	await Promise.all(
		Array.from(viteFolders, async (viteFolder) => {
			await fs.promises.rm(new URL('manifest.json', viteFolder), { force: true });
			// Other files written by Vite, such as `build.license` output, must survive the cleanup.
			// https://github.com/withastro/astro/issues/18685
			try {
				await fs.promises.rmdir(new URL(viteFolder));
			} catch (error) {
				const code = (error as NodeJS.ErrnoException).code;
				if (code !== 'ENOENT' && code !== 'ENOTEMPTY' && code !== 'EEXIST') throw error;
			}
		}),
	);
}
