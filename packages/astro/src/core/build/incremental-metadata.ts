import type { IncrementalBuildModuleMeta } from '../../types/public/common.js';

export function createContentDataIncrementalMetadata(): IncrementalBuildModuleMeta {
	return { astroIncremental: { kind: 'content-data' } };
}

export function isContentDataIncrementalModule(
	info: { meta?: Record<string, any> } | null | undefined,
): boolean {
	const meta = info?.meta as Partial<IncrementalBuildModuleMeta> | undefined;
	return meta?.astroIncremental?.kind === 'content-data';
}
