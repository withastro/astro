import type { SSRResult } from '../../types/public/internal.js';
import type { AstroEnvironmentNames } from '../constants.js';
import { prependForwardSlash, removeFileExtension } from '../path.js';
import { viteID } from '../util.js';
import type { PageBuildData, StylesheetAsset, ViteID } from './types.js';

export interface BuildInternals {
	/**
	 * Maps a key describing the exact set of CSS modules bundled into a chunk of the
	 * prerender environment to the CSS asset filename emitted for that chunk. The SSR
	 * environment renames its own CSS assets to these filenames when they are backed by
	 * the same CSS source modules, so the prerender and server builds don't emit
	 * duplicate stylesheets for shared layouts (#17298).
	 */
	prerenderCssAssetByModuleKey: Map<string, string>;

	/**
	 * If script is inlined, its id and inlined code is mapped here. The resolved id is
	 * an URL like "/_astro/something.js" but will no longer exist as the content is now
	 * inlined in this map.
	 */
	inlinedScripts: Map<string, string>;

	// A mapping of specifiers like astro/client/idle.js to the hashed bundled name.
	// Used to render pages with the correct specifiers.
	entrySpecifierToBundleMap: Map<string, string>;

	/**
	 * Specifiers written to `entrySpecifierToBundleMap` by the prerender environment
	 * that have not been overwritten by the SSR or client environments. These point
	 * to chunk files inside the prerender output directory, which is deleted after
	 * page generation. They must be stripped from the SSR manifest to avoid dangling
	 * references.
	 */
	prerenderOnlyEntrySpecifiers: Set<string>;

	/**
	 * A map for page-specific information.
	 */
	pagesByKeys: Map<string, PageBuildData>;

	/**
	 * A map for page-specific information by Vite ID (a path-like string)
	 */
	pagesByViteID: Map<ViteID, PageBuildData>;

	/**
	 * A map for page-specific information by a client:only component
	 */
	pagesByClientOnly: Map<string, Set<PageBuildData>>;

	/**
	 * A map for page-specific information by a script in an Astro file
	 */
	pagesByScriptId: Map<string, Set<PageBuildData>>;

	/**
	 * A map for page-specific information by a hydrated component
	 */
	pagesByHydratedComponent: Map<string, Set<PageBuildData>>;

	/**
	 * A map of hydrated components, client:only components and scripts to the pages that
	 * render them outside of any propagated asset boundary (e.g. a content collection entry).
	 * Pages in `pagesByHydratedComponent`, `pagesByClientOnly` or `pagesByScriptId` that are
	 * missing here only reach the entry through content that they may never render.
	 */
	pagesByDirectClientEntry: Map<string, Set<PageBuildData>>;

	/**
	 * A map of hydrated components to export names that are discovered during the SSR build.
	 * These will be used as the top-level entrypoints for the client build.
	 *
	 * @example
	 * '/project/Component1.jsx' => ['default']
	 * '/project/Component2.jsx' => ['Counter', 'Timer']
	 * '/project/Component3.jsx' => ['*']
	 */
	discoveredHydratedComponents: Map<string, string[]>;
	/**
	 * A list of client:only components to export names that are discovered during the SSR build.
	 * These will be used as the top-level entrypoints for the client build.
	 *
	 * @example
	 * '/project/Component1.jsx' => ['default']
	 * '/project/Component2.jsx' => ['Counter', 'Timer']
	 * '/project/Component3.jsx' => ['*']
	 */
	discoveredClientOnlyComponents: Map<string, string[]>;
	/**
	 * A list of scripts that are discovered during the SSR build.
	 * These will be used as the top-level entrypoints for the client build.
	 */
	discoveredScripts: Set<string>;

	/**
	 * Map of propagated module ids (usually something like `/Users/...blog.mdx?astroPropagatedAssets`)
	 * to a set of stylesheets that it uses.
	 */
	propagatedStylesMap: Map<string, Set<StylesheetAsset>>;

	// A list of all static files created during the build. Used for SSR.
	staticFiles: Set<string>;

	// A list of all static chunks and assets that are built in the client
	clientChunksAndAssets: Set<string>;

	// All of the input modules for the client.
	clientInput: Set<string>;

	manifestFileName?: string;
	prerenderEntryFileName?: string;
	componentMetadata: SSRResult['componentMetadata'];
	middlewareEntryPoint: URL | undefined;
	loggerEntryPoint: URL | undefined;
	astroActionsEntryPoint: URL | undefined;

	/**
	 * Assets that need to be moved from SSR/prerender directories to the client directory.
	 * Populated during generateBundle by vitePluginSSRAssets.
	 * Map of environment name -> Set of asset filenames.
	 */
	ssrAssetsPerEnvironment: Map<AstroEnvironmentNames, Set<string>>;

	/**
	 * Output directory hrefs whose `.vite/manifest.json` was written only because Astro forced
	 * `build.manifest` on that environment. Populated by vitePluginSSRAssets and cleaned up
	 * after the build.
	 */
	astroViteManifestDirectories: Set<string>;

	/**
	 * Chunks extracted during build that need post-build injection (manifest, content).
	 * Populated by top-level buildApp, consumed by post plugin.
	 */
	extractedChunks?: Array<{
		fileName: string;
		code: string;
		moduleIds: string[];
		prerender: boolean;
	}>;

	/**
	 * Component exports that were rendered during the SSR build.
	 * Used by the client build to distinguish between CSS that was tree-shaken
	 * because the component it is scoped to (`cssScopeTo`) wasn't rendered in SSR
	 * vs CSS that was included in SSR.
	 */
	ssrRenderedExports?: Map<string, Set<string>>;

	/**
	 * Map of page component path -> dependency hash for incremental builds.
	 * Populated during the prerender Rolldown build by the incremental plugin.
	 */
	pageDependencyHashes?: Map<string, string>;

	/**
	 * Map of content entry root-relative `filePath` -> render-graph hash for
	 * incremental builds. Keyed to match what the content runtime reports when it
	 * renders an entry, so a path's cache entry can be invalidated when a component
	 * imported by the content it renders changes.
	 */
	contentEntryRenderHashes?: Map<string, string>;

	/**
	 * Set of page component paths whose render graph contains a server island.
	 * Populated during the prerender Rolldown build by the incremental plugin.
	 * Such pages bake key-bound ciphertext into their HTML, so the incremental
	 * cache only reuses them while the encryption key is unchanged.
	 */
	serverIslandPageComponents?: Set<string>;

	/** Images kept in the output even without a transform. */
	referencedImages?: ReadonlySet<string>;

	/** Maps a source image path to every source image path emitted to the same output file. */
	sharedImageFiles?: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * Creates internal maps used to coordinate the CSS and HTML plugins.
 * @returns {BuildInternals}
 */
export function createBuildInternals(): BuildInternals {
	return {
		clientInput: new Set(),
		prerenderCssAssetByModuleKey: new Map(),
		inlinedScripts: new Map(),
		entrySpecifierToBundleMap: new Map<string, string>(),
		prerenderOnlyEntrySpecifiers: new Set<string>(),
		pagesByKeys: new Map(),
		pagesByViteID: new Map(),
		pagesByClientOnly: new Map(),
		pagesByScriptId: new Map(),
		pagesByHydratedComponent: new Map(),
		pagesByDirectClientEntry: new Map(),
		propagatedStylesMap: new Map(),
		discoveredHydratedComponents: new Map(),
		discoveredClientOnlyComponents: new Map(),
		discoveredScripts: new Set(),
		staticFiles: new Set(),
		componentMetadata: new Map(),
		astroActionsEntryPoint: undefined,
		middlewareEntryPoint: undefined,
		loggerEntryPoint: undefined,
		clientChunksAndAssets: new Set(),
		ssrAssetsPerEnvironment: new Map(),
		astroViteManifestDirectories: new Set(),
	};
}

/**
 * Gets or creates the set of SSR assets for a given environment.
 * Handles type casting from Vite's string environment name to AstroEnvironmentNames.
 */
export function getOrCreateSSRAssets(internals: BuildInternals, envName: string): Set<string> {
	const key = envName as AstroEnvironmentNames;
	let assets = internals.ssrAssetsPerEnvironment.get(key);
	if (!assets) {
		assets = new Set();
		internals.ssrAssetsPerEnvironment.set(key, assets);
	}
	return assets;
}

/**
 * Gets the set of SSR assets for a given environment, or an empty set if none exist.
 */
export function getSSRAssets(internals: BuildInternals, envName: string): Set<string> {
	return internals.ssrAssetsPerEnvironment.get(envName as AstroEnvironmentNames) ?? new Set();
}

export function trackPageData(
	internals: BuildInternals,
	_component: string,
	pageData: PageBuildData,
	componentModuleId: string,
	componentURL: URL,
): void {
	pageData.moduleSpecifier = componentModuleId;
	internals.pagesByKeys.set(pageData.key, pageData);
	internals.pagesByViteID.set(viteID(componentURL), pageData);
}

/**
 * Tracks client-only components to the pages they are associated with.
 */
export function trackClientOnlyPageDatas(
	internals: BuildInternals,
	pageData: PageBuildData,
	clientOnlys: string[],
) {
	for (const clientOnlyComponent of clientOnlys) {
		let pageDataSet: Set<PageBuildData>;
		// clientOnlyComponent will be similar to `/@fs{moduleID}`
		if (internals.pagesByClientOnly.has(clientOnlyComponent)) {
			pageDataSet = internals.pagesByClientOnly.get(clientOnlyComponent)!;
		} else {
			pageDataSet = new Set<PageBuildData>();
			internals.pagesByClientOnly.set(clientOnlyComponent, pageDataSet);
		}
		pageDataSet.add(pageData);
	}
}

/**
 * Tracks scripts to the pages they are associated with.
 */
export function trackScriptPageDatas(
	internals: BuildInternals,
	pageData: PageBuildData,
	scriptIds: string[],
) {
	for (const scriptId of scriptIds) {
		let pageDataSet: Set<PageBuildData>;
		if (internals.pagesByScriptId.has(scriptId)) {
			pageDataSet = internals.pagesByScriptId.get(scriptId)!;
		} else {
			pageDataSet = new Set<PageBuildData>();
			internals.pagesByScriptId.set(scriptId, pageDataSet);
		}
		pageDataSet.add(pageData);
	}
}

/**
 * Tracks hydrated components to the pages they are associated with.
 */
export function trackHydratedComponentPageDatas(
	internals: BuildInternals,
	pageData: PageBuildData,
	hydratedComponents: string[],
) {
	for (const hydratedComponent of hydratedComponents) {
		let pageDataSet: Set<PageBuildData>;
		if (internals.pagesByHydratedComponent.has(hydratedComponent)) {
			pageDataSet = internals.pagesByHydratedComponent.get(hydratedComponent)!;
		} else {
			pageDataSet = new Set<PageBuildData>();
			internals.pagesByHydratedComponent.set(hydratedComponent, pageDataSet);
		}
		pageDataSet.add(pageData);
	}
}

/**
 * Tracks hydrated components, client:only components and scripts to the pages that render
 * them outside of any propagated asset boundary.
 */
export function trackDirectClientEntryPageDatas(
	internals: BuildInternals,
	pageData: PageBuildData,
	entryIds: string[],
) {
	for (const entryId of entryIds) {
		let pageDataSet = internals.pagesByDirectClientEntry.get(entryId);
		if (!pageDataSet) {
			pageDataSet = new Set<PageBuildData>();
			internals.pagesByDirectClientEntry.set(entryId, pageDataSet);
		}
		pageDataSet.add(pageData);
	}
}

/**
 * Whether the page renders the client entry outside of any propagated asset boundary.
 * Accepts the same id forms as `getPageDatasByClientOnlyID`.
 */
export function isClientEntryDirectlyOnPage(
	internals: BuildInternals,
	viteid: ViteID,
	pageData: PageBuildData,
): boolean {
	const ids = [
		viteid,
		`/@fs${prependForwardSlash(viteid)}`,
		`/@fs${prependForwardSlash(removeFileExtension(viteid))}`,
	];
	return ids.some((id) => internals.pagesByDirectClientEntry.get(id)?.has(pageData));
}

export function* getPageDatasByClientOnlyID(
	internals: BuildInternals,
	viteid: ViteID,
): Generator<PageBuildData, void, unknown> {
	const pagesByClientOnly = internals.pagesByClientOnly;
	if (pagesByClientOnly.size) {
		// 1. Try the viteid
		let pageBuildDatas = pagesByClientOnly.get(viteid);

		// 2. Try prepending /@fs
		if (!pageBuildDatas) {
			let pathname = `/@fs${prependForwardSlash(viteid)}`;
			pageBuildDatas = pagesByClientOnly.get(pathname);
		}

		// 3. Remove the file extension
		// BUG! The compiler partially resolves .jsx to remove the file extension so we have to check again.
		// We should probably get rid of all `@fs` usage and always fully resolve via Vite,
		// but this would be a bigger change.
		if (!pageBuildDatas) {
			let pathname = `/@fs${prependForwardSlash(removeFileExtension(viteid))}`;
			pageBuildDatas = pagesByClientOnly.get(pathname);
		}
		if (pageBuildDatas) {
			for (const pageData of pageBuildDatas) {
				yield pageData;
			}
		}
	}
}

export function getPageDataByViteID(
	internals: BuildInternals,
	viteid: ViteID,
): PageBuildData | undefined {
	if (internals.pagesByViteID.has(viteid)) {
		return internals.pagesByViteID.get(viteid);
	}
	return undefined;
}

export function hasPrerenderedPages(internals: BuildInternals) {
	for (const pageData of internals.pagesByKeys.values()) {
		if (pageData.route.prerender) {
			return true;
		}
	}
	return false;
}
