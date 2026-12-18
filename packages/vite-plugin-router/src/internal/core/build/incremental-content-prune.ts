/**
 * Types of the incremental content-module pruning the build host may plan. The host reads the
 * previous build's content graph and decides which deferred content modules the bundle can leave
 * out; the build records the plan in `BuildInternals` and runs again with every module when a
 * render needs a pruned one.
 */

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

/** Whether `err` was thrown by a render that needed a content module the plan pruned. */
export function isPrunedContentEntryError(
	err: unknown,
): err is Error & { code: typeof PRUNED_CONTENT_ERROR_CODE; entryPath: string } {
	return (
		typeof err === 'object' &&
		err !== null &&
		(err as Record<string, unknown>).code === PRUNED_CONTENT_ERROR_CODE &&
		typeof (err as Record<string, unknown>).entryPath === 'string'
	);
}
