import crypto from 'node:crypto';
import nodeFs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin as VitePlugin } from 'vite';
import { FONTS_SERVER_ADDRESS_PLACEHOLDER } from '../../../assets/fonts/constants.js';
import { BEFORE_HYDRATION_SCRIPT_ID } from '@astrojs/vite-plugin-astro/_internal/vite-plugin-scripts/index.js';
import { MODULES_MJS_VIRTUAL_ID, PROPAGATED_ASSET_FLAG } from '../../../content/consts.js';
import { hasContentFlag } from '../../../content/utils.js';
import { ASTRO_VITE_ENVIRONMENT_NAMES } from '../../constants.js';
import { removeQueryString } from '../../path.js';
import {
	CSS_LANGS_RE,
	rootRelativePath,
} from '@astrojs/vite-plugin-router/_internal/core/viteUtils.js';
import { moduleIsTopLevelPage } from '@astrojs/vite-plugin-router/_internal/core/build/graph.js';
import { PAGE_SCRIPT_ID } from '../../../vite-plugin-scripts/index.js';
import {
	type BuiltContentPruneData,
	generatePrunedContentModulesCode,
	type PrerenderCssChunk,
} from '../incremental-content-prune.js';
import {
	createContentDataIncrementalMetadata,
	isContentDataIncrementalModule,
} from '../incremental-metadata.js';
import type { BuildInternals } from '@astrojs/vite-plugin-router/_internal/core/build/internal.js';
import { getPageDataByViteID } from '@astrojs/vite-plugin-router/_internal/core/build/internal.js';
import type {
	PageBuildData,
	StylesheetAsset,
} from '@astrojs/vite-plugin-router/_internal/core/build/types.js';

type AstParseFn = (input: string) => { body: readonly any[] };

interface HashableModuleInfo {
	code?: string | null;
	importedIds: readonly string[];
	dynamicallyImportedIds: readonly string[];
	importers?: readonly string[];
	dynamicImporters?: readonly string[];
	meta?: Record<string, any>;
}

interface ModuleGraph {
	getModuleInfo(id: string): HashableModuleInfo | null;
	getFileName(referenceId: string): string;
}

interface HashableModuleGraph extends ModuleGraph {
	getModuleIds(): IterableIterator<string>;
	getWatchFiles?(): string[];
	parse?: AstParseFn;
}

interface TransitiveGraphCache {
	hashes: Map<string, string>;
	serverIslandModules: Set<string>;
}

/** Each placeholder pattern paired with the token that has to be present for it to match. */
const ASSET_PLACEHOLDERS = [
	{ token: '__ASTRO_ASSET_IMAGE__', pattern: /__ASTRO_ASSET_IMAGE__([\w$]+)__(?:_(.*?)__)?/g },
	{ token: '__VITE_ASSET__', pattern: /__VITE_ASSET__([\w$]+)__(?:\$_(.*?)__)?/g },
	{ token: 'import.meta.ROLLDOWN_FILE_URL_', pattern: /import\.meta\.ROLLDOWN_FILE_URL_([\w$]+)/g },
];

/**
 * Strip the fonts server address variable declaration from module code. The
 * fonts plugin assigns the ephemeral HTTP server's AddressInfo to a variable
 * named {@link FONTS_SERVER_ADDRESS_PLACEHOLDER}; the value includes an
 * OS-assigned port that differs between builds. Removing the declaration
 * (but keeping the stable variable reference) prevents the volatile port
 * from poisoning the dependency hash.
 */
const FONTS_ADDRESS_DECLARATION = new RegExp(
	`(?:const|let|var)\\s+${FONTS_SERVER_ADDRESS_PLACEHOLDER}\\s*=[^;]+;`,
);

/**
 * Replace the emit handles of imported assets with the file names they resolve
 * to. Handles are assigned by the bundler in the order modules finish
 * transforming, so two builds of the same sources can hand the same asset a
 * different handle, while the file name it resolves to is content-hashed and
 * stable. If a handle does not resolve to a file, the placeholder is left as
 * it is; the worst case is an unnecessary re-render, not a stale one.
 */
function resolveAssetPlaceholders(graph: ModuleGraph, code: string): string {
	let resolved = code;
	for (const { token, pattern } of ASSET_PLACEHOLDERS) {
		if (!resolved.includes(token)) continue;
		resolved = resolved.replace(pattern, (placeholder, handle, postfix = '') => {
			try {
				return graph.getFileName(handle) + postfix;
			} catch {
				return placeholder;
			}
		});
	}
	if (resolved.includes(FONTS_SERVER_ADDRESS_PLACEHOLDER)) {
		resolved = resolved.replace(FONTS_ADDRESS_DECLARATION, '');
	}
	return resolved;
}

/**
 * Module `meta` key carrying compiled CSS captured during `transform` in the
 * prerender build. Storing it on module metadata instead of a closure map lets
 * persistent bundler caches replay it without re-running `transform`.
 */
const COMPILED_CSS_META_KEY = 'astroIncrementalCompiledCss';

/**
 * Hash a sorted set of module ids together with each module's compiled output.
 * Hashing the transformed `code` from the bundle (rather than the source file on
 * disk) reflects what actually ships and covers virtual modules, which have no
 * file on disk but still carry generated code. Emitted-asset placeholders in
 * that code are resolved to their file names first, since the handles
 * themselves are not stable between builds.
 *
 * CSS modules are a special case: Vite extracts their content during the
 * prerender build, leaving `code` as an empty string. For those modules the
 * compiled CSS captured during `transform` is used instead, which reflects
 * the full output of any CSS preprocessor (Sass partials, Less imports,
 * `additionalData`, etc.) rather than just the entry file on disk (#17974).
 */
function hashModules(graph: ModuleGraph, sortedIds: string[]): string {
	const hasher = crypto.createHash('sha256');
	for (const id of sortedIds) {
		hasher.update(id);
		hasher.update('\n');
		const info = graph.getModuleInfo(id);
		const code = info?.code;
		if (code != null && code.length > 0) {
			hasher.update(resolveAssetPlaceholders(graph, code));
		} else if (CSS_LANGS_RE.test(id)) {
			// Vite extracts CSS into separate assets, so the module's `code` in
			// the prerender bundle is empty. Use the compiled CSS captured during
			// transform, which includes resolved preprocessor imports (#17974).
			// Fall back to the raw source file for modules the transform hook
			// did not see (e.g. virtual CSS modules).
			const compiled = info?.meta?.[COMPILED_CSS_META_KEY];
			if (typeof compiled === 'string') {
				hasher.update(resolveAssetPlaceholders(graph, compiled));
			} else {
				try {
					hasher.update(nodeFs.readFileSync(removeQueryString(id), 'utf-8'));
				} catch {
					// Virtual CSS or unreadable file — skip. The worst case is a
					// cache miss (re-render), never a stale hit.
				}
			}
		}
		hasher.update('\n');
	}
	return hasher.digest('hex');
}

/**
 * Build a transitive hash for every module with one pass over the dependency graph.
 * Strongly connected components collapse cycles into a DAG, whose hashes can be
 * folded into every importer without walking shared dependencies again for each root.
 */
function createTransitiveGraphCache(graph: HashableModuleGraph): TransitiveGraphCache {
	const modules = new Map<string, HashableModuleInfo | null>();
	const dependencies = new Map<string, string[]>();
	const excludedModules = new Set<string>();
	const pending = [...graph.getModuleIds()];
	for (const id of pending) {
		if (modules.has(id)) continue;

		const info = graph.getModuleInfo(id);
		modules.set(id, info);
		if (isContentDataIncrementalModule(info)) {
			excludedModules.add(id);
			continue;
		}

		const importedIds = [...(info?.importedIds ?? []), ...(info?.dynamicallyImportedIds ?? [])];
		dependencies.set(id, importedIds);
		pending.push(...importedIds);
	}
	for (const id of excludedModules) modules.delete(id);
	for (const [id, importedIds] of dependencies) {
		dependencies.set(
			id,
			importedIds.filter((importedId) => !excludedModules.has(importedId)),
		);
	}

	const reverseDependencies = new Map<string, string[]>();
	for (const id of modules.keys()) reverseDependencies.set(id, []);
	for (const [id, importedIds] of dependencies) {
		for (const importedId of importedIds) reverseDependencies.get(importedId)?.push(id);
	}

	const visited = new Set<string>();
	const finishOrder: string[] = [];
	for (const rootId of modules.keys()) {
		if (visited.has(rootId)) continue;
		visited.add(rootId);
		const stack: Array<[string, number]> = [[rootId, 0]];
		while (stack.length > 0) {
			const frame = stack[stack.length - 1];
			const importedIds = dependencies.get(frame[0]) ?? [];
			if (frame[1] < importedIds.length) {
				const importedId = importedIds[frame[1]++];
				if (!visited.has(importedId)) {
					visited.add(importedId);
					stack.push([importedId, 0]);
				}
			} else {
				finishOrder.push(frame[0]);
				stack.pop();
			}
		}
	}

	const componentByModule = new Map<string, number>();
	const components: string[][] = [];
	for (const rootId of finishOrder.toReversed()) {
		if (componentByModule.has(rootId)) continue;
		const componentIndex = components.length;
		const component: string[] = [];
		const stack = [rootId];
		componentByModule.set(rootId, componentIndex);
		while (stack.length > 0) {
			const id = stack.pop()!;
			component.push(id);
			for (const importerId of reverseDependencies.get(id) ?? []) {
				if (!componentByModule.has(importerId)) {
					componentByModule.set(importerId, componentIndex);
					stack.push(importerId);
				}
			}
		}
		components.push(component.sort());
	}

	const componentDependencies = components.map(() => new Set<number>());
	const componentImporters = components.map(() => new Set<number>());
	for (const [id, importedIds] of dependencies) {
		const componentIndex = componentByModule.get(id)!;
		for (const importedId of importedIds) {
			const dependencyIndex = componentByModule.get(importedId)!;
			if (dependencyIndex === componentIndex) continue;
			componentDependencies[componentIndex].add(dependencyIndex);
			componentImporters[dependencyIndex].add(componentIndex);
		}
	}

	const componentHashes = new Map<number, string>();
	const componentHasServerIsland = new Map<number, boolean>();
	const unresolvedDependencies = componentDependencies.map((items) => items.size);
	const ready = unresolvedDependencies.flatMap((count, index) => (count === 0 ? [index] : []));
	for (const componentIndex of ready) {
		const hasher = crypto.createHash('sha256');
		hasher.update(hashModules(graph, components[componentIndex]));
		const dependencyHashes = [...componentDependencies[componentIndex]]
			.map((dependencyIndex) => componentHashes.get(dependencyIndex)!)
			.sort();
		for (const dependencyHash of dependencyHashes) {
			hasher.update('\n');
			hasher.update(dependencyHash);
		}
		componentHashes.set(componentIndex, hasher.digest('hex'));
		componentHasServerIsland.set(
			componentIndex,
			components[componentIndex].some(
				(id) => (modules.get(id)?.meta?.astro?.serverComponents?.length ?? 0) > 0,
			) ||
				[...componentDependencies[componentIndex]].some((dependencyIndex) =>
					componentHasServerIsland.get(dependencyIndex),
				),
		);

		for (const importerIndex of componentImporters[componentIndex]) {
			unresolvedDependencies[importerIndex]--;
			if (unresolvedDependencies[importerIndex] === 0) ready.push(importerIndex);
		}
	}

	return {
		hashes: new Map(
			[...componentByModule].map(([id, componentIndex]) => [
				id,
				componentHashes.get(componentIndex)!,
			]),
		),
		serverIslandModules: new Set(
			[...componentByModule]
				.filter(([, componentIndex]) => componentHasServerIsland.get(componentIndex))
				.map(([id]) => id),
		),
	};
}

/**
 * Hash the transitive graph of each client entrypoint and accumulate the result
 * against every page that uses it, keyed by page component.
 */
function collectClientEntrypointHashes(
	transitiveHashes: Map<string, string>,
	entrypointIds: Iterable<string>,
	pagesByEntrypoint: Map<string, Set<PageBuildData>>,
	hashesByComponent: Map<string, string[]>,
): void {
	for (const entrypointId of entrypointIds) {
		const pages = pagesByEntrypoint.get(entrypointId);
		if (!pages?.size) continue;

		const hash = transitiveHashes.get(entrypointId);
		if (!hash) continue;
		for (const pageData of pages) {
			let list = hashesByComponent.get(pageData.component);
			if (!list) {
				list = [];
				hashesByComponent.set(pageData.component, list);
			}
			list.push(hash);
		}
	}
}

/**
 * `client:only` components and hoisted `<script>` tags are not part of the
 * prerender module graph, so the per-route hash cannot see their transitive
 * dependencies. Each is a client-build entrypoint whose bundle, and everything it
 * imports, is emitted with a content-hashed URL (or inlined) into the page markup,
 * so a change anywhere in that graph must re-render the page. During the client
 * build we hash each entrypoint's transitive graph and fold it into the dependency
 * hash of every route that uses it.
 */
function foldClientDependencies(graph: HashableModuleGraph, internals: BuildInternals): void {
	const baseHashes = internals.pageDependencyHashes;
	if (!baseHashes) return;

	const { hashes: transitiveHashes } = createTransitiveGraphCache(graph);
	const hashesByComponent = new Map<string, string[]>();
	collectClientEntrypointHashes(
		transitiveHashes,
		internals.discoveredClientOnlyComponents.keys(),
		internals.pagesByClientOnly,
		hashesByComponent,
	);
	collectClientEntrypointHashes(
		transitiveHashes,
		internals.discoveredScripts,
		internals.pagesByScriptId,
		hashesByComponent,
	);

	for (const [component, clientHashes] of hashesByComponent) {
		const hasher = crypto.createHash('sha256');
		hasher.update(baseHashes.get(component) ?? '');
		for (const hash of clientHashes.sort()) {
			hasher.update('\n');
			hasher.update(hash);
		}
		baseHashes.set(component, hasher.digest('hex'));
	}
}

/**
 * Hash the render graph of every content entry, keyed by the entry's
 * root-relative `filePath` (matching what the content runtime reports at render
 * time). A content entry's render module (compiled MD/MDX) and the components it
 * imports are reachable only through the `content-data`-pruned bridges, so the
 * per-route hash never sees them. Seeding the traversal at each render module
 * captures them per entry, giving precise invalidation without pulling one
 * entry's graph into another route's hash.
 */
function collectContentEntryHashes(
	graph: HashableModuleGraph,
	root: URL,
	transitiveHashes: Map<string, string>,
): Map<string, string> {
	const entryHashes = new Map<string, string>();
	for (const id of graph.getModuleIds()) {
		if (!hasContentFlag(id, PROPAGATED_ASSET_FLAG)) continue;
		// e.g. "/abs/src/content/docs/one.mdx?astroPropagatedAssets" -> render module id.
		const renderModuleId = removeQueryString(id);
		const key = rootRelativePath(root, renderModuleId, false);
		const hash = transitiveHashes.get(renderModuleId);
		if (hash) entryHashes.set(key, hash);
	}
	return entryHashes;
}

function stylesheetValue(sheet: StylesheetAsset): string {
	return sheet.type === 'external' ? sheet.src : sheet.content;
}

function hashWithValues(base: string, values: string[]): string {
	const hasher = crypto.createHash('sha256');
	hasher.update(base);
	for (const value of values.sort()) {
		hasher.update('\n');
		hasher.update(value);
	}
	return hasher.digest('hex');
}

/**
 * Fold the bundle outputs a page embeds in its HTML into its dependency hash,
 * and the stylesheets a content entry propagates into its render hash.
 *
 * The hashes from {@link pluginIncremental} come from the module graph before
 * bundling, but restored HTML links content-hashed chunks and stylesheets, or
 * inlines their content. Those outputs change without any change to the page's
 * own graph when a plugin writes CSS after `transform` (e.g. UnoCSS, #18928) or
 * when another page's change regroups shared modules into different chunks.
 * Must run after every build environment has finished and before the
 * incremental cache is loaded.
 */
export function foldBundleOutputs(
	internals: BuildInternals,
	root: URL,
	rendererEntrypoints: string[],
): void {
	const pageHashes = internals.pageDependencyHashes;
	if (pageHashes) {
		const valuesByComponent = new Map<string, string[]>();
		const add = (pageData: PageBuildData, value: string | undefined) => {
			if (value === undefined) return;
			let values = valuesByComponent.get(pageData.component);
			if (!values) {
				values = [];
				valuesByComponent.set(pageData.component, values);
			}
			values.push(value);
		};
		const pageScript = internals.entrySpecifierToBundleMap.get(PAGE_SCRIPT_ID);
		for (const pageData of internals.pagesByKeys.values()) {
			for (const { sheet } of pageData.styles) add(pageData, stylesheetValue(sheet));
			add(pageData, pageScript);
		}
		for (const [id, pages] of internals.pagesByScriptId) {
			const value = internals.inlinedScripts.get(id) ?? internals.entrySpecifierToBundleMap.get(id);
			for (const pageData of pages) add(pageData, value);
		}
		// Every island also embeds the before-hydration chunk as `before-hydration-url`.
		const islandChunks = [...rendererEntrypoints, BEFORE_HYDRATION_SCRIPT_ID].map((entrypoint) =>
			internals.entrySpecifierToBundleMap.get(entrypoint),
		);
		const pagesWithIslands = new Set<PageBuildData>();
		for (const islands of [internals.pagesByHydratedComponent, internals.pagesByClientOnly]) {
			for (const [id, pages] of islands) {
				const value = internals.entrySpecifierToBundleMap.get(id);
				for (const pageData of pages) {
					add(pageData, value);
					pagesWithIslands.add(pageData);
				}
			}
		}
		for (const pageData of pagesWithIslands) {
			for (const chunk of islandChunks) add(pageData, chunk);
		}

		for (const [component, values] of valuesByComponent) {
			pageHashes.set(component, hashWithValues(pageHashes.get(component) ?? '', values));
		}
	}

	const entryHashes = internals.contentEntryRenderHashes;
	if (entryHashes) {
		for (const [id, sheets] of internals.propagatedStylesMap) {
			// Keyed the same way as `collectContentEntryHashes`.
			const key = rootRelativePath(root, removeQueryString(id), false);
			const hash = entryHashes.get(key);
			if (hash === undefined) continue;
			entryHashes.set(key, hashWithValues(hash, [...sheets].map(stylesheetValue)));
		}
	}
}

const toPosix = (fsPath: string) => fsPath.replaceAll('\\', '/');

function rootToPosixPrefix(root: URL): string {
	let fsPath: string;
	try {
		fsPath = toPosix(fileURLToPath(root));
	} catch {
		fsPath = decodeURIComponent(root.pathname);
	}
	return fsPath.endsWith('/') ? fsPath : `${fsPath}/`;
}

function toProjectFilePath(rootPrefix: string, id: string): string | null {
	if (!id || id.startsWith('\0')) return null;
	const clean = toPosix(removeQueryString(id));
	if (!clean.startsWith(rootPrefix)) return null;
	const rel = clean.slice(rootPrefix.length);
	return !rel || /(?:^|\/)(?:node_modules|\.astro)\//.test(rel) ? null : clean;
}

function collectPrerenderCssChunks(
	bundle: Record<string, any> | undefined,
	contentEntryRenderIds: ReadonlySet<string>,
): PrerenderCssChunk[] {
	if (!bundle) return [];
	const allImports = new Map<string, readonly string[]>();
	const cssChunks = new Map<string, PrerenderCssChunk>();
	for (const [fileName, out] of Object.entries(bundle)) {
		if (out?.type !== 'chunk') continue;
		allImports.set(fileName, out.imports ?? []);
		if (out.isEntry || out.isDynamicEntry || !(out.viteMetadata?.importedCss?.size > 0)) continue;
		const modules = Object.keys(out.modules ?? {})
			.filter(
				(id) =>
					!contentEntryRenderIds.has(toPosix(id)) && !hasContentFlag(id, PROPAGATED_ASSET_FLAG),
			)
			.sort();
		if (modules.length > 0) cssChunks.set(fileName, { name: out.name, modules });
	}
	if (cssChunks.size === 0) return [];
	// Post-order DFS so leaf CSS chunks claim their modules before importers in `codeSplitting.groups`.
	const visited = new Set<string>();
	const result: PrerenderCssChunk[] = [];
	const visit = (file: string) => {
		if (visited.has(file)) return;
		visited.add(file);
		for (const dep of allImports.get(file) ?? []) if (allImports.has(dep)) visit(dep);
		const chunk = cssChunks.get(file);
		if (chunk) result.push(chunk);
	};
	for (const key of [...cssChunks.keys()].sort(
		(a, b) => cssChunks.get(a)!.name.localeCompare(cssChunks.get(b)!.name) || (a < b ? -1 : 1),
	)) {
		visit(key);
	}
	return result;
}

function collectDirectEntryFeatures(
	graph: HashableModuleGraph,
	renderId: string,
	info: HashableModuleInfo,
): string[] {
	const features = new Set<string>();
	const dir = path.posix.dirname(toPosix(renderId));
	let parsed = false;
	if (graph.parse && info.code) {
		try {
			for (const node of graph.parse(info.code).body) {
				if (node.type !== 'ImportDeclaration') continue;
				const raw = String(node.source.value);
				const spec = raw.startsWith('.') ? path.posix.join(dir, raw) : raw;
				if (!node.specifiers.length) features.add(`i:${spec}`);
				for (const s of node.specifiers) {
					const name =
						s.type === 'ImportDefaultSpecifier'
							? 'default'
							: s.type === 'ImportNamespaceSpecifier'
								? '*'
								: (s.imported.name ?? String(s.imported.value));
					features.add(`i:${spec}\0${name}`);
				}
			}
			parsed = true;
		} catch {}
	}
	if (!parsed) for (const dep of info.importedIds) features.add(`d:${toPosix(dep)}`);
	for (const dep of info.dynamicallyImportedIds) features.add(`d:${toPosix(dep)}`);
	for (const c of info.meta?.astro?.hydratedComponents ?? [])
		features.add(`h:${c.resolvedPath}\0${c.exportName}`);
	for (const c of info.meta?.astro?.clientOnlyComponents ?? [])
		features.add(`c:${c.resolvedPath}\0${c.exportName}`);
	return [...features];
}

function collectPruneBuildData(
	graph: HashableModuleGraph,
	bundle: Record<string, any> | undefined,
	internals: BuildInternals,
	root: URL,
	serverIslandModules: ReadonlySet<string>,
): BuiltContentPruneData {
	const rootPrefix = rootToPosixPrefix(root);
	const allIds = [...graph.getModuleIds()];
	const contentRenderIds = new Set<string>();
	const entries = new Map<string, { sourcePath: string; features: string[] }>();
	const pinnedEntries = new Set<string>();
	const sharedFilePaths = new Set<string>();

	for (const id of allIds) {
		if (!hasContentFlag(id, PROPAGATED_ASSET_FLAG)) continue;
		const renderId = removeQueryString(id);
		const sourcePath = toPosix(renderId);
		const entryKey = rootRelativePath(root, renderId, false);
		contentRenderIds.add(sourcePath);
		const info = graph.getModuleInfo(renderId);
		if (serverIslandModules.has(renderId) || (info?.meta?.astro?.scripts?.length ?? 0) > 0) {
			pinnedEntries.add(entryKey);
		}
		entries.set(entryKey, {
			sourcePath,
			features: info ? collectDirectEntryFeatures(graph, renderId, info) : [],
		});
	}

	for (const id of allIds) {
		if (hasContentFlag(id, PROPAGATED_ASSET_FLAG)) continue;
		const projectPath = toProjectFilePath(rootPrefix, id);
		if (!projectPath) continue;
		if (contentRenderIds.has(projectPath)) {
			const info = graph.getModuleInfo(id);
			const importers = [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])];
			if (
				!importers.some(
					(imp) =>
						!hasContentFlag(imp, PROPAGATED_ASSET_FLAG) &&
						imp !== MODULES_MJS_VIRTUAL_ID &&
						!toPosix(imp).endsWith('/content-modules.mjs'),
				)
			) {
				continue;
			}
		}
		sharedFilePaths.add(projectPath);
	}
	for (const wf of graph.getWatchFiles?.() ?? []) {
		const projectPath = toProjectFilePath(rootPrefix, wf);
		if (projectPath && !contentRenderIds.has(projectPath)) sharedFilePaths.add(projectPath);
	}

	return {
		sharedFilePaths,
		entries,
		pinnedEntries,
		prerenderCssChunks: internals.contentPrunePlan
			? []
			: collectPrerenderCssChunks(bundle, contentRenderIds),
	};
}

/**
 * Captures a dependency hash for each prerendered page route during the build.
 *
 * The base hash is derived during the prerender build from the sorted set of all
 * transitive module dependencies of the page, so any change to the page's
 * template, layouts, components, or utilities produces a different hash. During
 * the client build, the hash of each `client:only` component's and hoisted
 * `<script>`'s own module graph is folded in, since those never enter the
 * prerender graph. Content entries are hashed separately per entry, since their
 * render modules sit behind `content-data`-pruned bridges.
 */
export function pluginIncremental(internals: BuildInternals, root: URL): VitePlugin {
	const rootPrefix = rootToPosixPrefix(root);

	return {
		name: '@astro/plugin-incremental',
		applyToEnvironment(environment) {
			return (
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender ||
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.client
			);
		},
		outputOptions(outputOptions) {
			const chunks = internals.contentPrunePlan?.previousCache.prerenderCssChunks;
			const opts = outputOptions as Record<string, any>;
			if (
				this.environment?.name !== ASTRO_VITE_ENVIRONMENT_NAMES.prerender ||
				!chunks?.length ||
				opts.codeSplitting === false ||
				opts.manualChunks
			) {
				return;
			}
			const existing = typeof opts.codeSplitting === 'object' ? opts.codeSplitting : {};
			const replayGroups = chunks.map(({ name, modules }) => {
				const set = new Set(modules);
				return { name, test: (id: string) => set.has(id) };
			});
			opts.codeSplitting = {
				...existing,
				groups: [...(Array.isArray(existing.groups) ? existing.groups : []), ...replayGroups],
			};
		},
		load(id) {
			const plan = internals.contentPrunePlan;
			if (
				this.environment?.name !== ASTRO_VITE_ENVIRONMENT_NAMES.prerender ||
				!plan ||
				(id !== MODULES_MJS_VIRTUAL_ID && toPosix(removeQueryString(id)) !== plan.contentModulesId)
			) {
				return null;
			}
			return {
				code: generatePrunedContentModulesCode(plan),
				map: { mappings: '' },
				meta: createContentDataIncrementalMetadata(),
			};
		},
		transform: {
			filter: {
				id: CSS_LANGS_RE,
			},
			handler(code, id) {
				if (
					this.environment?.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender &&
					CSS_LANGS_RE.test(id)
				) {
					return {
						meta: {
							[COMPILED_CSS_META_KEY]: code,
						},
					};
				}
			},
		},
		generateBundle(_options, bundle) {
			if (this.environment?.name === ASTRO_VITE_ENVIRONMENT_NAMES.client) {
				foldClientDependencies(this, internals);
				if (internals.builtContentPruneData) {
					const built = internals.builtContentPruneData;
					const contentPaths = new Set([...built.entries.values()].map((e) => e.sourcePath));
					const watchFiles = (this as { getWatchFiles?: () => string[] }).getWatchFiles?.() ?? [];
					for (const id of [...this.getModuleIds(), ...watchFiles]) {
						const projectPath = toProjectFilePath(rootPrefix, id);
						if (projectPath && !contentPaths.has(projectPath)) {
							built.sharedFilePaths.add(projectPath);
						}
					}
				}
				return;
			}

			const transitiveGraph = createTransitiveGraphCache(this);
			const hashes = new Map<string, string>();
			const serverIslandComponents = new Set<string>();
			for (const id of this.getModuleIds()) {
				const info = this.getModuleInfo(id);
				if (!info) continue;
				if (!moduleIsTopLevelPage(info)) continue;

				const pageData = getPageDataByViteID(internals, info.id);
				if (!pageData) continue;

				const hash = transitiveGraph.hashes.get(info.id);
				if (!hash) continue;

				// Key by component path (e.g. "src/pages/blog/[slug].astro")
				hashes.set(pageData.component, hash);
				if (transitiveGraph.serverIslandModules.has(info.id)) {
					serverIslandComponents.add(pageData.component);
				}
			}

			internals.pageDependencyHashes = hashes;
			internals.contentEntryRenderHashes = collectContentEntryHashes(
				this,
				root,
				transitiveGraph.hashes,
			);
			internals.serverIslandPageComponents = serverIslandComponents;
			internals.builtContentPruneData = collectPruneBuildData(
				this,
				bundle as Record<string, any> | undefined,
				internals,
				root,
				transitiveGraph.serverIslandModules,
			);
		},
	};
}
