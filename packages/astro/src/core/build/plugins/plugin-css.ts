import { createHash } from 'node:crypto';
import path from 'node:path';
import type { BuildOptions, ResolvedConfig, Plugin as VitePlugin, Rolldown } from 'vite';
import { isCSSRequest } from 'vite';
import { ASTRO_VITE_ENVIRONMENT_NAMES } from '../../constants.js';
import { isPropagatedAssetBoundary } from '@astrojs/runtime/_internal/core/head-propagation/boundary.js';
import { VIRTUAL_PAGE_RESOLVED_MODULE_ID } from '../../../vite-plugin-pages/const.js';
import { isBuildableCSSRequest } from '../../../vite-plugin-astro-server/util.js';
import {
	getDirectPageAndPropagatedOwners,
	getParentExtendedModuleInfos,
	moduleIsTopLevelPage,
} from '../graph.js';
import type { BuildInternals } from '../internal.js';
import { getClientEntryCssOwners, getPageDataByViteID } from '../internal.js';
import type { PageBuildData, StaticBuildOptionsInput, StylesheetAsset } from '../types.js';
import { cleanChunkName } from '../util.js';
import { normalizeEntryId } from './plugin-component-entry.js';
import { shouldInlineAsset } from './util.js';

/***** ASTRO PLUGIN *****/

export function pluginCSS(
	options: StaticBuildOptionsInput,
	internals: BuildInternals,
): VitePlugin[] {
	return rollupPluginAstroBuildCSS({
		buildOptions: options,
		internals,
	});
}

/***** ROLLUP SUB-PLUGINS *****/

interface PluginOptions {
	internals: BuildInternals;
	buildOptions: StaticBuildOptionsInput;
}

function isBuildCssBoundary(id: string): boolean {
	// Stop at propagated asset boundaries and virtual page entries: above a virtual page
	// entry sit `virtual:astro:pages` and `virtual:astro:manifest`, which runtime modules
	// such as `astro:i18n` and `astro:config/server` import. Stopping at the virtual entry
	// lets pages imported by other pages (e.g. partials or locale wrappers) propagate CSS
	// to their importers without leaking into unrelated routes.
	// https://github.com/withastro/astro/issues/18762
	return isPropagatedAssetBoundary(id) || id.startsWith(VIRTUAL_PAGE_RESOLVED_MODULE_ID);
}

function rollupPluginAstroBuildCSS(options: PluginOptions): VitePlugin[] {
	const { internals, buildOptions } = options;
	const { settings } = buildOptions;

	let resolvedConfig: ResolvedConfig;

	// stylesheet filenames are kept in here until "post", when they are rendered and ready to be inlined
	const pagesToCss: Record<string, Record<string, { order: number; depth: number }>> = {};
	// Map of module Ids (usually something like `/Users/...blog.mdx?astroPropagatedAssets`) to its imported CSS
	const moduleIdToPropagatedCss: Record<string, Set<string>> = {};
	// Map of page module specifiers to the CSS module IDs assigned to them by the SSR/prerender builds
	const pageToSsrCssModules: Record<string, Set<string>> = {};
	// Map of propagated asset boundary IDs (e.g. `/Users/...blog.mdx?astroPropagatedAssets`) to
	// the CSS module IDs assigned to them by the SSR/prerender builds
	const propagatedToSsrCssModules: Record<string, Set<string>> = {};

	/**
	 * Whether the SSR/prerender build already assigned every one of `cssModuleIds` to the given
	 * owner (a page or a propagated asset boundary), excluding CSS that Vite tree-shook because
	 * the component it is scoped to (`cssScopeTo`) was never rendered on the server
	 * (https://github.com/withastro/astro/issues/16251).
	 */
	function hasServerRenderedCss(
		ownerCssModules: Set<string> | undefined,
		cssModuleIds: string[],
		ctx: { getModuleInfo: Rolldown.GetModuleInfo },
	): boolean {
		return cssModuleIds.every((id) => {
			if (!ownerCssModules?.has(id)) return false;
			const cssScopeTo = ctx.getModuleInfo(id)?.meta?.vite?.cssScopeTo as
				| [string, string]
				| undefined;
			return !cssScopeTo || !!internals.ssrRenderedExports?.get(cssScopeTo[0])?.has(cssScopeTo[1]);
		});
	}

	// Client CSS module ID -> name of the CSS-only chunk the planner assigns it to
	const clientCssChunkNames = new Map<string, string>();

	/**
	 * Plans how the client build splits CSS. Rolldown chunks modules by the entries
	 * (islands, scripts) that reach them, but Astro delivers CSS per page, so a chunk's single
	 * stylesheet can mix CSS a page already has from the server build with CSS it still needs.
	 * The planner gives every client CSS module a signature: the pages and content entries that
	 * load it, each marked by whether the server build already put it there. Modules with the same
	 * signature share one CSS-only chunk, so each page or entry either has all of a client
	 * stylesheet already or none of it.
	 * JS chunking is unchanged: the groups only match stylesheets that export nothing to JS
	 * (not CSS Modules, `?inline`, `?raw` or `?url` imports).
	 */
	const clientCssPlannerPlugin: VitePlugin = {
		name: 'astro:rollup-plugin-client-css-planner',
		applyToEnvironment(environment) {
			return environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.client;
		},
		buildEnd() {
			clientCssChunkNames.clear();
			const bySignature = new Map<string, string[]>();
			for (const id of this.getModuleIds()) {
				if (!isSideEffectCSSRequest(id)) continue;
				const consumers = new Set<string>();
				for (const { info } of getParentExtendedModuleInfos(id, this)) {
					const { pages: entryPages, propagatedIds } = getOwnersByClientEntry(
						info.id,
						-1,
						internals,
					);
					if (
						entryPages.length === 0 &&
						propagatedIds.length === 0 &&
						info.importers.length === 0 &&
						info.dynamicImporters.length === 0
					) {
						// Entries not attributed to any page (e.g. `injectScript('page')`)
						consumers.add('\0unattributed');
					}
					for (const { pageData } of entryPages) {
						// Pages that already have the module stay in the signature: a chunk must be
						// on the server for all of its pages, or for none of them
						const onServer = hasServerRenderedCss(
							pageToSsrCssModules[pageData.moduleSpecifier],
							[id],
							this,
						);
						consumers.add(`${onServer ? 'server' : 'client'}:${pageData.key}`);
					}
					// Content entries get the chunk's CSS unless their server build already has all of it
					for (const propagatedId of propagatedIds) {
						const onServer = hasServerRenderedCss(
							propagatedToSsrCssModules[propagatedId],
							[id],
							this,
						);
						consumers.add(`${onServer ? 'server' : 'client'}:${propagatedId}`);
					}
				}
				const signature = [...consumers].sort().join('\n');
				const ids = bySignature.get(signature);
				if (ids) ids.push(id);
				else bySignature.set(signature, [id]);
			}
			for (const [signature, ids] of bySignature) {
				ids.sort();
				const base = path.parse(ids[0].split('?')[0]).name;
				const hash = createHash('sha256').update(signature).digest('hex').slice(0, 8);
				for (const id of ids) clientCssChunkNames.set(id, `${base}-${hash}`);
			}
		},
		outputOptions(outputOptions) {
			// Without CSS code splitting, Vite bundles all CSS into one stylesheet for every page
			if (
				!this.environment.config.build.cssCodeSplit ||
				outputOptions.codeSplitting === false ||
				outputOptions.inlineDynamicImports === true
			) {
				return;
			}
			// `clientCssChunkNames` is filled in `buildEnd`, which runs after this hook but before chunking
			const cssGroup = {
				test: (id: string) => clientCssChunkNames.has(id),
				name: (id: string) => clientCssChunkNames.get(id) ?? null,
				// Rolldown picks groups by priority before array position: outrank the user's groups
				// so none of them takes a planned CSS module
				priority: Number.MAX_SAFE_INTEGER,
				// Override the user's top-level `codeSplitting` limits, which apply to every group
				// that doesn't set its own and would otherwise drop CSS modules from the plan
				minSize: 0,
				maxSize: Number.POSITIVE_INFINITY,
				minModuleSize: 0,
				maxModuleSize: Number.POSITIVE_INFINITY,
				minShareCount: 1,
			};
			return { ...outputOptions, ...withCodeSplittingGroup(outputOptions, cssGroup) };
		},
	};

	const cssBuildPlugin: VitePlugin = {
		name: 'astro:rollup-plugin-build-css',

		applyToEnvironment(environment) {
			return (
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.client ||
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr ||
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender
			);
		},

		async generateBundle(_outputOptions, bundle) {
			if (
				this.environment?.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr ||
				this.environment?.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender
			) {
				for (const [, chunk] of Object.entries(bundle)) {
					if (chunk.type !== 'chunk') continue;

					// Deduplicate CSS assets between the prerender and SSR environments.
					// Both environments bundle shared layouts separately, which emits one CSS
					// asset per environment for the same CSS source modules (e.g. `index.X.css`
					// and `_..Y.css`). The prerender build runs first and records its CSS asset
					// filenames keyed by the chunk's CSS module set; the SSR build then renames
					// its matching assets to the prerender filenames, so both end up as a single
					// file once assets are moved to the client directory.
					// Keyed by module identity rather than content hash because plugins that
					// scan the environment's module graph (e.g. Tailwind) can produce slightly
					// different content for the same CSS source in each environment.
					const cssModuleIds = Object.keys(chunk.modules || {}).filter(isCSSRequest);
					const importedCss = (chunk.viteMetadata as ViteMetadata | undefined)?.importedCss;
					if (cssModuleIds.length > 0 && importedCss?.size === 1) {
						const moduleKey = cssModuleIds.sort().join('\n');
						const [assetFileName] = importedCss;
						if (this.environment?.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender) {
							internals.prerenderCssAssetByModuleKey.set(moduleKey, assetFileName);
						} else {
							const prerenderFileName = internals.prerenderCssAssetByModuleKey.get(moduleKey);
							if (prerenderFileName && prerenderFileName !== assetFileName) {
								renameBundleAsset(bundle, assetFileName, prerenderFileName);
							}
						}
					}

					// Track which component exports were rendered during SSR.
					// This is used by the client build to determine if cssScopeTo CSS
					// was tree-shaken (component not rendered in SSR) vs included.
					for (const [moduleId, moduleInfo] of Object.entries(chunk.modules || {})) {
						if (moduleInfo.renderedExports.length > 0) {
							const existing = internals.ssrRenderedExports?.get(moduleId);
							if (existing) {
								for (const exp of moduleInfo.renderedExports) {
									existing.add(exp);
								}
							} else {
								internals.ssrRenderedExports ??= new Map();
								internals.ssrRenderedExports.set(moduleId, new Set(moduleInfo.renderedExports));
							}
						}
					}
				}
			}

			// A page loads a client chunk through the hydrated components, `client:only` components
			// and scripts it renders, statically or through `import()`. The chunk's CSS is added to
			// each of those pages unless the page's server build already includes all of it.
			// Styles of dynamically imported modules go in the HTML rather than being left to Vite's
			// preload, because the preload list is shared by every page: it cannot skip a file only on
			// the pages that already have its styles. https://github.com/withastro/astro/issues/18767
			if (this.environment?.name === ASTRO_VITE_ENVIRONMENT_NAMES.client) {
				// Client CSS assets that at least one page links or inlines
				const cssOnPages = new Set<string>();
				// Client CSS assets that an entry not attributed to any page can load, e.g. a
				// script added with `injectScript('page')`. Only Vite's preload delivers them.
				// https://github.com/withastro/astro/issues/18137
				const cssForUnattributedEntries = new Set<string>();

				for (const chunk of Object.values(bundle)) {
					if (chunk.type !== 'chunk') continue;
					const meta = chunk.viteMetadata as ViteMetadata;
					if (meta.importedCss.size < 1) continue;

					const cssModuleIds = Object.keys(chunk.modules).filter((id) => isCSSRequest(id));
					let loadedByUnattributedEntry = cssModuleIds.length === 0;
					// Walk up from CSS modules only. Rolldown can merge unrelated modules into the
					// chunk, and walking from those would attribute its CSS to pages that never
					// load it. https://github.com/withastro/astro/issues/17043
					for (const id of cssModuleIds) {
						for (const { info, order } of getParentExtendedModuleInfos(id, this)) {
							const { pages: entryPages, propagatedIds } = getOwnersByClientEntry(
								info.id,
								order,
								internals,
							);
							if (
								entryPages.length === 0 &&
								propagatedIds.length === 0 &&
								info.importers.length === 0 &&
								info.dynamicImporters.length === 0
							) {
								loadedByUnattributedEntry = true;
							}
							for (const { pageData, order: cssOrder } of entryPages) {
								if (
									hasServerRenderedCss(
										pageToSsrCssModules[pageData.moduleSpecifier],
										cssModuleIds,
										this,
									)
								) {
									continue;
								}
								appendCSSToPage(pageData, meta, pagesToCss, -1, cssOrder, this.environment.name);
								for (const cssId of meta.importedCss) cssOnPages.add(cssId);
							}
							for (const propagatedId of propagatedIds) {
								if (
									hasServerRenderedCss(propagatedToSsrCssModules[propagatedId], cssModuleIds, this)
								) {
									continue;
								}
								const propagatedCss = (moduleIdToPropagatedCss[propagatedId] ??= new Set());
								for (const cssId of meta.importedCss) {
									propagatedCss.add(cssId);
									cssOnPages.add(cssId);
								}
							}
						}
					}
					if (loadedByUnattributedEntry) {
						for (const cssId of meta.importedCss) cssForUnattributedEntries.add(cssId);
					}
				}

				// Stylesheets of hydrated and `client:only` components share order -1, so `cssOrder`
				// sorts them by depth alone. An island's CSS can span several stylesheets (see
				// `clientCssPlannerPlugin`); a higher depth for the ones the browser applies first
				// keeps their import order in the cascade.
				const ranks = getClientCssRanks(bundle);
				for (const cssToInfo of Object.values(pagesToCss)) {
					for (const [cssId, info] of Object.entries(cssToInfo)) {
						const rank = ranks.get(cssId);
						if (rank !== undefined && info.order === -1 && info.depth === -1) {
							info.depth = ranks.size - rank;
						}
					}
				}

				// Every page that can load a client chunk, statically or through `import()`, now
				// has the chunk's styles in its HTML, from the server build or from `pagesToCss`.
				// Remove them from `importedCss`, which Vite turns into the preload list of dynamic
				// imports, so the browser doesn't load them again under another URL
				// (https://github.com/withastro/astro/issues/18677), and delete the files no page
				// links. A deleted file left in `importedCss` would 404 when preloaded
				// (https://github.com/withastro/astro/issues/18191).
				for (const chunk of Object.values(bundle)) {
					if (chunk.type !== 'chunk') continue;
					const importedCss = (chunk.viteMetadata as ViteMetadata).importedCss;
					for (const cssId of importedCss) {
						if (cssForUnattributedEntries.has(cssId)) continue;
						importedCss.delete(cssId);
						if (!cssOnPages.has(cssId)) delete bundle[cssId];
					}
				}
				return;
			}

			for (const [, chunk] of Object.entries(bundle)) {
				if (chunk.type !== 'chunk') continue;
				if ('viteMetadata' in chunk === false) continue;
				const meta = chunk.viteMetadata as ViteMetadata;

				// Skip if the chunk has no CSS, we want to handle CSS chunks only
				if (meta.importedCss.size < 1) continue;

				// For this CSS chunk, walk parents until you find a page. Add the CSS to that page.
				for (const id of Object.keys(chunk.modules)) {
					// Only walk up for dependencies that are CSS
					if (!isCSSRequest(id)) continue;

					const parentModuleInfos = getParentExtendedModuleInfos(id, this, isBuildCssBoundary);
					for (const { info: pageInfo, depth, order } of parentModuleInfos) {
						if (isPropagatedAssetBoundary(pageInfo.id)) {
							const propagatedCss = (moduleIdToPropagatedCss[pageInfo.id] ??= new Set());
							for (const css of meta.importedCss) {
								propagatedCss.add(css);
							}
							(propagatedToSsrCssModules[pageInfo.id] ??= new Set()).add(id);
						} else if (moduleIsTopLevelPage(pageInfo)) {
							const pageViteID = pageInfo.id;
							const pageData = getPageDataByViteID(internals, pageViteID);
							if (pageData) {
								appendCSSToPage(pageData, meta, pagesToCss, depth, order, this.environment?.name);
								if (isRenderedByServerEnvironment(pageData, this.environment?.name)) {
									(pageToSsrCssModules[pageData.moduleSpecifier] ??= new Set()).add(id);
								}
							}
						}
					}
				}
			}
		},
	};

	// Keeps server/prerender CSS modules grouped by their owning routes and propagated asset
	// boundaries so co-chunked pages do not merge unrelated stylesheets into a single
	// `vite:css-post` asset. https://github.com/withastro/astro/issues/18762
	const cssGroupByEnv = new Map<string, Map<string, string>>();
	const getOrCreateEnvCssGroup = (envName: string): Map<string, string> => {
		let map = cssGroupByEnv.get(envName);
		if (!map) {
			map = new Map();
			cssGroupByEnv.set(envName, map);
		}
		return map;
	};
	const serverCssIsolationPlugin: VitePlugin = {
		name: 'astro:rollup-plugin-isolate-server-css',

		applyToEnvironment(environment) {
			return (
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr ||
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender
			);
		},

		outputOptions(outputOptions) {
			const envName = this.environment?.name;
			if (!envName) return;
			if (
				!this.environment.config.build.cssCodeSplit ||
				outputOptions.codeSplitting === false ||
				outputOptions.inlineDynamicImports === true
			) {
				return;
			}

			const cssModuleToGroup = getOrCreateEnvCssGroup(envName);
			const cssGroup: CodeSplittingGroup = {
				debugName: 'astro-server-css',
				test: (id: string) => cssModuleToGroup.has(id),
				name: (id: string) => cssModuleToGroup.get(id) ?? null,
				priority: Number.MAX_SAFE_INTEGER,
				minSize: 0,
				maxSize: Number.POSITIVE_INFINITY,
				minModuleSize: 0,
				maxModuleSize: Number.POSITIVE_INFINITY,
				minShareCount: 1,
			};

			return { ...outputOptions, ...withCodeSplittingGroup(outputOptions, cssGroup) };
		},

		buildEnd() {
			const envName = this.environment?.name;
			if (!envName) return;
			if (!this.environment.config.build.cssCodeSplit) return;
			const cssModuleToGroup = getOrCreateEnvCssGroup(envName);
			cssModuleToGroup.clear();

			const ownerKeyToCssIds = new Map<string, { cssIds: string[]; singlePageId?: string }>();
			let hasUnownedCss = false;
			for (const id of this.getModuleIds()) {
				if (!isChunkStylesheetRequest(id)) continue;

				const owners = new Set<string>();
				let pageCount = 0;
				let singlePageId: string | undefined;

				const { pages, propagatedIds } = getDirectPageAndPropagatedOwners(id, this);
				for (const propagatedId of propagatedIds) {
					owners.add(`p:${propagatedId}`);
				}
				for (const info of pages) {
					const pageData = getPageDataByViteID(internals, info.id);
					if (pageData && isRenderedByServerEnvironment(pageData, envName)) {
						const pageOwner = `r:${pageData.moduleSpecifier}`;
						if (!owners.has(pageOwner)) {
							owners.add(pageOwner);
							pageCount++;
							singlePageId = info.id;
						}
					}
				}

				if (owners.size === 0) {
					hasUnownedCss = true;
					continue;
				}
				const ownerKey = Array.from(owners).sort().join('\n');
				let entry = ownerKeyToCssIds.get(ownerKey);
				if (!entry) {
					entry = {
						cssIds: [],
						singlePageId: pageCount === 1 && owners.size === 1 ? singlePageId : undefined,
					};
					ownerKeyToCssIds.set(ownerKey, entry);
				}
				entry.cssIds.push(id);
			}

			if (ownerKeyToCssIds.size === 0 || (ownerKeyToCssIds.size === 1 && !hasUnownedCss)) {
				return;
			}

			const usedNames = new Set<string>();
			for (const { cssIds, singlePageId } of ownerKeyToCssIds.values()) {
				const baseName = cleanChunkName(getCssGroupBaseName(singlePageId ?? cssIds[0]));
				let groupName = baseName;
				let suffix = 2;
				while (usedNames.has(groupName)) {
					groupName = `${baseName}-${suffix++}`;
				}
				usedNames.add(groupName);
				for (const cssId of cssIds) {
					cssModuleToGroup.set(cssId, groupName);
				}
			}
		},
	};

	const singleCssPlugin: VitePlugin = {
		name: 'astro:rollup-plugin-single-css',
		enforce: 'post',
		applyToEnvironment(environment) {
			return (
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.client ||
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr ||
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender
			);
		},
		configResolved(config) {
			resolvedConfig = config;
		},
		generateBundle(_, bundle) {
			// If user disable css code-splitting, search for Vite's hardcoded
			// `style.css` and add it as css for each page.
			// Ref: https://github.com/vitejs/vite/blob/b2c0ee04d4db4a0ef5a084c50f49782c5f88587c/packages/vite/src/node/plugins/html.ts#L690-L705
			if (resolvedConfig.build.cssCodeSplit) return;
			const cssChunk = Object.values(bundle).find(
				(chunk) => chunk.type === 'asset' && chunk.name === 'style.css',
			);
			if (cssChunk === undefined) return;
			for (const pageData of internals.pagesByKeys.values()) {
				const cssToInfoMap = (pagesToCss[pageData.moduleSpecifier] ??= {});
				cssToInfoMap[cssChunk.fileName] = { depth: -1, order: -1 };
			}
		},
	};

	let assetsInlineLimit: NonNullable<BuildOptions['assetsInlineLimit']>;
	const inlineStylesheetsPlugin: VitePlugin = {
		name: 'astro:rollup-plugin-inline-stylesheets',
		enforce: 'post',
		applyToEnvironment(environment) {
			return (
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.client ||
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr ||
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender
			);
		},
		configResolved(config) {
			assetsInlineLimit = config.build.assetsInlineLimit;
		},
		async generateBundle(_outputOptions, bundle) {
			const inlineConfig = settings.config.build.inlineStylesheets;

			Object.entries(bundle).forEach(([id, stylesheet]) => {
				if (
					stylesheet.type !== 'asset' ||
					stylesheet.name?.endsWith('.css') !== true ||
					typeof stylesheet.source !== 'string'
				)
					return;

				// Delete empty CSS chunks. In prerender these are likely duplicates
				// from SSR.
				if (stylesheet.source.length === 0) {
					delete bundle[id];
					return;
				}

				const toBeInlined =
					inlineConfig === 'always'
						? true
						: inlineConfig === 'never'
							? false
							: shouldInlineAsset(stylesheet.source, stylesheet.fileName, assetsInlineLimit);

				// there should be a single js object for each stylesheet,
				// allowing the single reference to be shared and checked for duplicates
				const sheet: StylesheetAsset = toBeInlined
					? { type: 'inline', content: stylesheet.source }
					: { type: 'external', src: stylesheet.fileName };

				let sheetAddedToPage = false;

				internals.pagesByKeys.forEach((pageData) => {
					const orderingInfo = pagesToCss[pageData.moduleSpecifier]?.[stylesheet.fileName];
					if (orderingInfo !== undefined) {
						// Check if this stylesheet was already added to this page.
						// We check both inline (by content) and external (by src) styles to prevent
						// duplicates that can occur when CSS is imported from both a page's frontmatter
						// and a component's script tag, or when the same plugin runs in both SSR and client builds.
						const alreadyAdded = pageData.styles.some((s) => {
							if (s.sheet.type === 'external' && sheet.type === 'external') {
								return s.sheet.src === sheet.src;
							}
							if (s.sheet.type === 'inline' && sheet.type === 'inline') {
								return s.sheet.content === sheet.content;
							}
							return false;
						});

						if (!alreadyAdded) {
							pageData.styles.push({ ...orderingInfo, sheet });
						}
						sheetAddedToPage = true;
					}
				});

				// Apply `moduleIdToPropagatedCss` information to `internals.propagatedStylesMap`.
				// NOTE: It's pretty much a copy over to `internals.propagatedStylesMap` as it should be
				// completely empty. The whole propagation handling could be better refactored in the future.
				for (const moduleId in moduleIdToPropagatedCss) {
					if (!moduleIdToPropagatedCss[moduleId].has(stylesheet.fileName)) continue;
					let propagatedStyles = internals.propagatedStylesMap.get(moduleId);
					if (!propagatedStyles) {
						propagatedStyles = new Set();
						internals.propagatedStylesMap.set(moduleId, propagatedStyles);
					}
					if (!hasStylesheet(propagatedStyles, sheet)) {
						propagatedStyles.add(sheet);
					}
					sheetAddedToPage = true;
				}

				const wasInlined = toBeInlined && sheetAddedToPage;
				// Stylesheets referenced by a chunk (via importedAssets for ?url imports,
				// or importedCss for normal CSS imports) are delivered by Vite's preload
				// helper at runtime and must not be treated as orphaned.
				const wasAddedToChunk = Object.values(bundle).some(
					(chunk) =>
						chunk.type === 'chunk' &&
						(chunk.viteMetadata?.importedAssets?.has(id) ||
							chunk.viteMetadata?.importedCss?.has(id)),
				);
				const isOrphaned = !sheetAddedToPage && !wasAddedToChunk;

				if (wasInlined || isOrphaned) {
					// wasInlined : CSS is already added to all used pages
					// isOrphaned : CSS is already used in a merged chunk
					// we can delete it from the bundle
					// and make sure no chunks reference it via `importedCss` (for Vite preloading)
					// to avoid duplicate CSS.
					delete bundle[id];
					for (const chunk of Object.values(bundle)) {
						if (chunk.type === 'chunk') {
							chunk.viteMetadata?.importedCss?.delete(id);
						}
					}
				}
			});
		},
	};

	return [
		clientCssPlannerPlugin,
		serverCssIsolationPlugin,
		cssBuildPlugin,
		singleCssPlugin,
		inlineStylesheetsPlugin,
	];
}

/***** UTILITY FUNCTIONS *****/

const cssModuleRE = /\.module\.\w+(?:$|\?)/;
const urlRE = /(?:\?|&)url(?:&|$)/;
const urlOrWorkerRE = /[?&](?:url|worker|sharedworker)(?:&|$)/;

/** Whether `id` is a stylesheet that only adds CSS to the page and exports nothing */
function isSideEffectCSSRequest(id: string): boolean {
	return isBuildableCSSRequest(id) && !cssModuleRE.test(id) && !urlRE.test(id);
}

function isChunkStylesheetRequest(id: string): boolean {
	return isBuildableCSSRequest(id) && !urlOrWorkerRE.test(id);
}

function getCssGroupBaseName(id: string): string {
	const cleanId = id.split('?', 1)[0];
	const base = path.posix.basename(cleanId.replaceAll('\\', '/'));
	const ext = path.posix.extname(base);
	const stem = ext ? base.slice(0, -ext.length) : base;
	return stem || 'style';
}

type CodeSplittingOptions = Exclude<Rolldown.OutputOptions['codeSplitting'], boolean | undefined>;
type CodeSplittingGroup = NonNullable<CodeSplittingOptions['groups']>[number];

/**
 * Returns output options that put `group` first in `codeSplitting.groups` and keep the user's
 * chunking. Rolldown ignores `manualChunks` and `advancedChunks` once `codeSplitting` is set, so
 * they are migrated the way Rolldown migrates them: `advancedChunks` is the old name of
 * `codeSplitting`, and `manualChunks` becomes a group whose `name` calls it.
 */
function withCodeSplittingGroup(
	options: Rolldown.OutputOptions,
	group: CodeSplittingGroup,
): Partial<Rolldown.OutputOptions> {
	const { manualChunks, advancedChunks } = options as Rolldown.OutputOptions & {
		advancedChunks?: CodeSplittingOptions;
	};
	const base: CodeSplittingOptions =
		typeof options.codeSplitting === 'object' ? options.codeSplitting : (advancedChunks ?? {});
	const groups: CodeSplittingGroup[] = [group, ...(base.groups ?? [])];
	if (typeof manualChunks === 'function' && groups.length === 1) {
		groups.push({
			name: (id: string, ctx: { getModuleInfo: Rolldown.GetModuleInfo }) =>
				manualChunks(id, {
					getModuleInfo: (moduleId: string) => ctx.getModuleInfo(moduleId),
				} as any),
		} as CodeSplittingGroup);
	}
	return {
		codeSplitting: { ...base, groups },
		manualChunks: undefined,
		advancedChunks: undefined,
	} as Partial<Rolldown.OutputOptions>;
}

/**
 * Renames an emitted asset in the bundle and updates every chunk's Vite metadata
 * that references the old filename. Used to give an SSR CSS asset the filename of
 * the equivalent prerender CSS asset so the two builds don't emit duplicate files.
 */
function renameBundleAsset(
	bundle: Rolldown.OutputBundle,
	fromFileName: string,
	toFileName: string,
) {
	const asset = bundle[fromFileName];
	// Never clobber an asset that already exists under the target name in this bundle.
	if (!asset || asset.type !== 'asset' || bundle[toFileName]) return;

	// Mutate `fileName` in place instead of re-keying the bundle object: the bundle
	// is a Rolldown proxy that ignores direct key assignment, and the writer emits
	// files based on `fileName`, not the bundle key.
	asset.fileName = toFileName;

	for (const chunk of Object.values(bundle)) {
		if (chunk.type !== 'chunk') continue;
		const meta = chunk.viteMetadata as ViteMetadata | undefined;
		if (meta?.importedCss?.delete(fromFileName)) {
			meta.importedCss.add(toFileName);
		}
		if (meta?.importedAssets?.delete(fromFileName)) {
			meta.importedAssets.add(toFileName);
		}
	}
}

function hasStylesheet(sheets: Iterable<StylesheetAsset>, sheet: StylesheetAsset): boolean {
	for (const existing of sheets) {
		if (existing.type === 'external' && sheet.type === 'external' && existing.src === sheet.src) {
			return true;
		}
		if (
			existing.type === 'inline' &&
			sheet.type === 'inline' &&
			existing.content === sheet.content
		) {
			return true;
		}
	}
	return false;
}

/**
 * Ranks the client CSS assets in the order the browser applies them: the CSS of a chunk's
 * static imports, then the chunk's own CSS, then the CSS of its dynamic imports. An asset
 * reached from several entries keeps the rank of the first entry that reaches it.
 */
function getClientCssRanks(bundle: Rolldown.OutputBundle): Map<string, number> {
	const ranks = new Map<string, number>();
	const visited = new Set<string>();
	const visit = (fileName: string) => {
		const chunk = bundle[fileName];
		if (visited.has(fileName) || chunk?.type !== 'chunk') return;
		visited.add(fileName);
		for (const imported of chunk.imports) visit(imported);
		for (const cssId of (chunk.viteMetadata as ViteMetadata).importedCss) {
			if (!ranks.has(cssId)) ranks.set(cssId, ranks.size);
		}
		for (const imported of chunk.dynamicImports) visit(imported);
	};
	for (const chunk of Object.values(bundle)) {
		if (chunk.type === 'chunk' && chunk.isEntry) visit(chunk.fileName);
	}
	return ranks;
}

/**
 * Returns the direct pages and propagated asset boundaries that load the client module `id`
 * as a hydrated component, a `client:only` component, or a `<script>`, with the order to give
 * the module's CSS on each page.
 */
function getOwnersByClientEntry(
	id: string,
	order: number,
	internals: BuildInternals,
): {
	pages: Array<{ pageData: PageBuildData; order: number }>;
	propagatedIds: string[];
} {
	const entryId = normalizeEntryId(id);
	const owners = getClientEntryCssOwners(internals, entryId);
	const pages: Array<{ pageData: PageBuildData; order: number }> = [];
	for (const pageData of owners.pages) {
		pages.push({ pageData, order: -1 });
	}
	for (const pageData of owners.scriptPages) {
		pages.push({ pageData, order });
	}
	return { pages, propagatedIds: [...owners.propagatedIds] };
}

type ViteMetadata = {
	importedAssets: Set<string>;
	importedCss: Set<string>;
};

/**
 * Whether the page is rendered by the given server environment: SSR renders on-demand
 * pages and prerender renders prerendered pages. Always false for the client environment.
 */
function isRenderedByServerEnvironment(
	pageData: PageBuildData,
	environmentName: string | undefined,
): boolean {
	if (environmentName === ASTRO_VITE_ENVIRONMENT_NAMES.ssr) return !pageData.route.prerender;
	if (environmentName === ASTRO_VITE_ENVIRONMENT_NAMES.prerender) return pageData.route.prerender;
	return false;
}

function appendCSSToPage(
	pageData: PageBuildData,
	meta: ViteMetadata,
	pagesToCss: Record<string, Record<string, { order: number; depth: number }>>,
	depth: number,
	order: number,
	environmentName: string | undefined,
) {
	// In SSR/prerender builds, only add CSS to pages that match the current environment.
	// SSR build handles non-prerendered pages, prerender build handles prerendered pages.
	// Client build adds CSS to all pages.
	if (environmentName === ASTRO_VITE_ENVIRONMENT_NAMES.ssr && pageData.route.prerender) {
		return;
	}
	if (environmentName === ASTRO_VITE_ENVIRONMENT_NAMES.prerender && !pageData.route.prerender) {
		return;
	}

	for (const importedCssImport of meta.importedCss) {
		// CSS is prioritized based on depth. Shared CSS has a higher depth due to being imported by multiple pages.
		// Depth info is used when sorting the links on the page.
		const cssInfo = pagesToCss[pageData.moduleSpecifier]?.[importedCssImport];
		if (cssInfo !== undefined) {
			if (depth < cssInfo.depth) {
				cssInfo.depth = depth;
			}

			// Update the order, preferring the lowest order we have.
			if (cssInfo.order === -1) {
				cssInfo.order = order;
			} else if (order < cssInfo.order && order > -1) {
				cssInfo.order = order;
			}
		} else {
			const cssToInfoRecord = (pagesToCss[pageData.moduleSpecifier] ??= {});
			cssToInfoRecord[importedCssImport] = { depth, order };
		}
	}
}
