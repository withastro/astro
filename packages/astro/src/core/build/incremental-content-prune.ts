import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import v8 from 'node:v8';
import pLimit from 'p-limit';
import type { AstroSettings } from '../../types/astro.js';
import { computeConfigHash } from './config-hash/index.js';
import { type IncrementalManifest, readIncrementalManifest } from './incremental.js';
import { computeLockfileHash } from './lockfile/index.js';

const CACHE_VERSION = 1;
const CACHE_FILE = 'incremental-content-graph.v8';
const FULL_BUILD_FALLBACK_RATIO = 0.5;
export const PRUNED_CONTENT_ERROR_CODE = 'ASTRO_PRUNED_CONTENT_ENTRY';

export interface PrerenderCssChunk {
	name: string;
	modules: string[];
}

export interface ContentPruneCache {
	version: number;
	configHash: string;
	lockfileHash: string;
	sharedFiles: Record<string, string>;
	entries: Record<string, { sourceHash: string; renderHash: string }>;
	anchorEntries: string[];
	anchorFeatures: string[];
	pinnedEntries: string[];
	prerenderCssChunks: PrerenderCssChunk[];
}

export interface BuiltContentPruneData {
	sharedFilePaths: Set<string>;
	entries: Map<string, { sourcePath: string; features: string[] }>;
	pinnedEntries: Set<string>;
	prerenderCssChunks: PrerenderCssChunk[];
}

export interface ContentPrunePlan {
	contentModulesId: string;
	currentEntries: Map<string, string>;
	keepEntries: Set<string>;
	prunedEntries: Set<string>;
	previousCache: ContentPruneCache;
}

export type PrunedContentEntryError = Error & {
	code: typeof PRUNED_CONTENT_ERROR_CODE;
	entryPath: string;
	/** Every pruned entry the build's stale paths need, when known before rendering. */
	neededEntries?: ReadonlySet<string>;
};

export function createPrunedContentEntriesError(
	neededEntries: ReadonlySet<string>,
): PrunedContentEntryError {
	const [entryPath] = neededEntries;
	return Object.assign(new Error(`Pruned content entry: ${entryPath}`), {
		code: PRUNED_CONTENT_ERROR_CODE,
		entryPath,
		neededEntries,
	} as const);
}

export function findPrunedContentEntryError(err: unknown): PrunedContentEntryError | null {
	const seen = new Set<unknown>();
	let current: unknown = err;
	while (typeof current === 'object' && current !== null && !seen.has(current)) {
		seen.add(current);
		const record = current as Record<string, unknown>;
		if (record.code === PRUNED_CONTENT_ERROR_CODE && typeof record.entryPath === 'string') {
			return current as PrunedContentEntryError;
		}
		current = record.cause;
	}
	return null;
}

const getCacheFile = (settings: AstroSettings) => new URL(CACHE_FILE, settings.config.cacheDir);

export function readContentPruneCache(
	settings: AstroSettings,
	configHash: string,
	lockfileHash: string,
): ContentPruneCache | null {
	try {
		const data = v8.deserialize(
			fs.readFileSync(getCacheFile(settings)),
		) as Partial<ContentPruneCache>;
		if (
			data?.version === CACHE_VERSION &&
			data.configHash === configHash &&
			data.lockfileHash === lockfileHash &&
			data.sharedFiles &&
			data.entries &&
			Array.isArray(data.anchorEntries)
		) {
			return data as ContentPruneCache;
		}
	} catch {}
	return null;
}

export function writeContentPruneCache(settings: AstroSettings, cache: ContentPruneCache): void {
	const file = getCacheFile(settings);
	fs.mkdirSync(new URL('./', file), { recursive: true });
	fs.writeFileSync(file, v8.serialize(cache));
}

const hashFileOnDisk = (filePath: string): Promise<string | null> =>
	fs.promises
		.readFile(filePath)
		.then((buf) => crypto.createHash('sha256').update(buf).digest('hex'))
		.catch(() => null);

async function hashPaths(
	paths: readonly string[],
	hashFile: (p: string) => Promise<string | null> = hashFileOnDisk,
): Promise<Map<string, string | null>> {
	const limit = pLimit(64);
	const hashes = await Promise.all(paths.map((p) => limit(() => hashFile(p))));
	return new Map(paths.map((p, i) => [p, hashes[i]]));
}

const CONTENT_MODULE_ENTRY_RE =
	/\[\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')\s*,\s*\(\)\s*=>\s*import\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')\s*\)\s*\]/g;

export function parseContentModulesMap(source: string): Map<string, string> | null {
	const entries = new Map<string, string>();
	for (const m of source.matchAll(CONTENT_MODULE_ENTRY_RE)) {
		entries.set((m[1] ?? m[2]).replace(/\\(.)/g, '$1'), (m[3] ?? m[4]).replace(/\\(.)/g, '$1'));
	}
	return entries.size > 0 ? entries : null;
}

export function generatePrunedContentModulesCode(plan: ContentPrunePlan): string {
	const stub = `function __astroPruned(p){const e=new Error("Pruned content entry: "+p);e.code=${JSON.stringify(PRUNED_CONTENT_ERROR_CODE)};e.entryPath=p;return e;}`;
	const rows = [...plan.currentEntries].map(([k, spec]) =>
		plan.keepEntries.has(k)
			? `\t[${JSON.stringify(k)}, () => import(${JSON.stringify(spec)})],`
			: `\t[${JSON.stringify(k)}, () => Promise.reject(__astroPruned(${JSON.stringify(k)}))],`,
	);
	return `${stub}\nexport default new Map([\n${rows.join('\n')}\n]);`;
}

export function selectAnchorEntries(entryFeatures: ReadonlyMap<string, readonly string[]>) {
	const covered = new Set<string>();
	const anchorEntries: string[] = [];
	const sorted = [...entryFeatures].sort(
		(a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1),
	);
	for (const [key, features] of sorted) {
		if (features.some((f) => !covered.has(f))) {
			anchorEntries.push(key);
			for (const f of features) covered.add(f);
		}
	}
	return { anchorEntries, anchorFeatures: [...covered].sort() };
}

export async function computeContentPruneKeepSet(opts: {
	previousCache: ContentPruneCache;
	previousManifest: IncrementalManifest;
	currentEntries: ReadonlyMap<string, string>;
	rootFsPath: string;
	hashFile?: (filePath: string) => Promise<string | null>;
}): Promise<{ keepEntries: Set<string>; prunedEntries: Set<string> } | null> {
	const { previousCache, previousManifest, currentEntries, rootFsPath, hashFile } = opts;
	if (currentEntries.size === 0) return null;

	const sharedEntries = Object.entries(previousCache.sharedFiles);
	const currentKeys = [...currentEntries.keys()];
	const absPaths = new Map(currentKeys.map((k) => [k, path.resolve(rootFsPath, k)]));
	const hashes = await hashPaths(
		[...new Set([...sharedEntries.map(([p]) => p), ...absPaths.values()])],
		hashFile,
	);
	if (sharedEntries.some(([p, expected]) => hashes.get(p) !== expected)) return null;

	const isUnchanged = (k: string) =>
		previousCache.entries[k] != null &&
		hashes.get(absPaths.get(k)!) === previousCache.entries[k].sourceHash;
	// Recompute anchors via a full build when an anchor entry changes or disappears.
	if (previousCache.anchorEntries.some((k) => !currentEntries.has(k) || !isUnchanged(k)))
		return null;

	const keepEntries = new Set<string>(previousCache.anchorEntries);
	for (const k of previousCache.pinnedEntries) if (currentEntries.has(k)) keepEntries.add(k);
	for (const k of currentKeys) if (!isUnchanged(k)) keepEntries.add(k);
	const deleted = new Set(Object.keys(previousCache.entries).filter((k) => !currentEntries.has(k)));

	// Keep co-rendered entries on any path touching a kept or deleted entry so re-rendering a
	// kept page or a page sharing a modified partial never misses a pruned partial.
	const base = new Set([...keepEntries, ...deleted]);
	for (const route of Object.values(previousManifest.routes)) {
		for (const p of Object.values(route.paths)) {
			const keys = p.contentHashes ? Object.keys(p.contentHashes) : [];
			if (keys.length >= 2 && keys.some((k) => base.has(k))) {
				for (const k of keys) if (currentEntries.has(k)) keepEntries.add(k);
			}
		}
	}

	if (keepEntries.size / currentEntries.size >= FULL_BUILD_FALLBACK_RATIO) return null;
	return { keepEntries, prunedEntries: new Set(currentKeys.filter((k) => !keepEntries.has(k))) };
}

export async function prepareContentPrunePlan(
	settings: AstroSettings,
): Promise<ContentPrunePlan | null> {
	const rootFsPath = fileURLToPath(settings.config.root);
	const [configHash, lockfileHash] = await Promise.all([
		computeConfigHash(settings.config),
		computeLockfileHash(rootFsPath),
	]);
	const previousManifest = readIncrementalManifest(settings, configHash, lockfileHash);
	const previousCache = previousManifest
		? readContentPruneCache(settings, configHash, lockfileHash)
		: null;
	if (!previousManifest || !previousCache) return null;
	const contentModulesUrl = new URL('content-modules.mjs', settings.dotAstroDir);
	const source = await fs.promises.readFile(contentModulesUrl, 'utf-8').catch(() => null);
	const currentEntries = source ? parseContentModulesMap(source) : null;
	if (!currentEntries) return null;
	const result = await computeContentPruneKeepSet({
		previousCache,
		previousManifest,
		currentEntries,
		rootFsPath,
	});
	return result
		? {
				contentModulesId: fileURLToPath(contentModulesUrl).replaceAll('\\', '/'),
				currentEntries,
				...result,
				previousCache,
			}
		: null;
}

/**
 * Add entries to a plan's bundle. Returns `null` when that leaves too little pruned for
 * the plan to be worth more than a full build.
 */
export function expandContentPrunePlan(
	plan: ContentPrunePlan,
	neededEntries: ReadonlySet<string>,
): ContentPrunePlan | null {
	const keepEntries = new Set([...plan.keepEntries, ...neededEntries]);
	if (keepEntries.size / plan.currentEntries.size >= FULL_BUILD_FALLBACK_RATIO) return null;
	return {
		...plan,
		keepEntries,
		prunedEntries: new Set([...plan.prunedEntries].filter((k) => !keepEntries.has(k))),
	};
}

export async function saveContentPruneCache(opts: {
	settings: AstroSettings;
	configHash: string;
	lockfileHash: string;
	prunePlan?: ContentPrunePlan;
	builtData: BuiltContentPruneData;
	finalEntryHashes: ReadonlyMap<string, string>;
	unkeyedContentEntries: ReadonlySet<string>;
}): Promise<void> {
	const { prunePlan, builtData, finalEntryHashes, unkeyedContentEntries } = opts;
	const prev = prunePlan?.previousCache;
	const sharedFiles: Record<string, string> = prev ? { ...prev.sharedFiles } : {};
	const sharedToHash = [...builtData.sharedFilePaths].filter((p) => !(p in sharedFiles));
	const builtEntries = [...builtData.entries];
	const hashed = await hashPaths([
		...new Set([...sharedToHash, ...builtEntries.map(([, d]) => d.sourcePath)]),
	]);
	for (const p of sharedToHash) if (hashed.get(p)) sharedFiles[p] = hashed.get(p)!;

	const entries: ContentPruneCache['entries'] = {};
	const pinned = new Set<string>([...builtData.pinnedEntries, ...unkeyedContentEntries]);
	if (prev && prunePlan) {
		for (const [k, v] of Object.entries(prev.entries)) {
			if (prunePlan.currentEntries.has(k)) entries[k] = v;
		}
		for (const k of prev.pinnedEntries) if (prunePlan.currentEntries.has(k)) pinned.add(k);
	}
	for (const [k, d] of builtEntries) {
		const sourceHash = hashed.get(d.sourcePath);
		if (sourceHash) entries[k] = { sourceHash, renderHash: finalEntryHashes.get(k) ?? '' };
	}

	let anchorEntries: string[];
	let anchorFeatures: string[];
	if (!prev) {
		({ anchorEntries, anchorFeatures } = selectAnchorEntries(
			new Map(builtEntries.map(([k, d]) => [k, d.features])),
		));
	} else {
		const covered = new Set(prev.anchorFeatures);
		const anchors = new Set(prev.anchorEntries);
		for (const [k, d] of builtEntries) {
			if (d.features.some((f) => !covered.has(f))) {
				for (const f of d.features) covered.add(f);
				anchors.add(k);
			}
		}
		anchorEntries = [...anchors];
		anchorFeatures = [...covered].sort();
	}

	writeContentPruneCache(opts.settings, {
		version: CACHE_VERSION,
		configHash: opts.configHash,
		lockfileHash: opts.lockfileHash,
		sharedFiles,
		entries,
		anchorEntries,
		anchorFeatures,
		pinnedEntries: [...pinned].sort(),
		prerenderCssChunks: prev ? prev.prerenderCssChunks : builtData.prerenderCssChunks,
	});
}
