import { isPropagatedAssetBoundary } from '@astrojs/runtime/_internal/core/head-propagation/boundary.js';
import type { Rolldown } from 'vite';

import { VIRTUAL_PAGE_RESOLVED_MODULE_ID } from '../../vite-plugin-pages/const.js';

interface ExtendedModuleInfo {
	info: Rolldown.ModuleInfo;
	depth: number;
	order: number;
}

// This walks up the dependency graph and yields out each ModuleInfo object.
export function getParentExtendedModuleInfos(
	id: string,
	ctx: { getModuleInfo: Rolldown.GetModuleInfo },
	until?: (importer: string) => boolean,
	depth = 0,
	order = 0,
	childId = '',
	seen = new Set<string>(),
	accumulated: ExtendedModuleInfo[] = [],
): ExtendedModuleInfo[] {
	seen.add(id);

	const info = ctx.getModuleInfo(id);
	if (info) {
		if (childId) {
			const idx = info.importedIds.indexOf(childId);
			if (idx === -1) {
				// Dynamic imports come after all normal imports. So first add the number of normal imports.
				order += info.importedIds.length;
				// Then add on the dynamic ones.
				order += info.dynamicallyImportedIds.indexOf(childId);
			} else {
				order += idx;
			}
		}
		accumulated.push({ info, depth, order });
	}

	if (info && !until?.(id)) {
		const importers = info.importers.concat(info.dynamicImporters);
		for (const imp of importers) {
			if (!seen.has(imp)) {
				getParentExtendedModuleInfos(imp, ctx, until, depth + 1, order, id, seen, accumulated);
			}
		}
	}

	return accumulated;
}

export function getParentModuleInfos(
	id: string,
	ctx: { getModuleInfo: Rolldown.GetModuleInfo },
	until?: (importer: string) => boolean,
	seen = new Set<string>(),
	accumulated: Rolldown.ModuleInfo[] = [],
): Rolldown.ModuleInfo[] {
	seen.add(id);

	const info = ctx.getModuleInfo(id);
	if (info) {
		accumulated.push(info);
	}

	if (info && !until?.(id)) {
		const importers = info.importers.concat(info.dynamicImporters);
		for (const imp of importers) {
			if (!seen.has(imp)) {
				getParentModuleInfos(imp, ctx, until, seen, accumulated);
			}
		}
	}

	return accumulated;
}

// Returns true if a module is a top-level page. We determine this based on whether
// it is imported by the top-level virtual module.
export function moduleIsTopLevelPage(info: Rolldown.ModuleInfo): boolean {
	return (
		info.importers[0]?.includes(VIRTUAL_PAGE_RESOLVED_MODULE_ID) ||
		info.dynamicImporters[0]?.includes(VIRTUAL_PAGE_RESOLVED_MODULE_ID)
	);
}

// This function walks the dependency graph, going up until it finds a page component.
// This could be a .astro page, a .markdown or a .md (or really any file extension for markdown files) page.
export function getTopLevelPageModuleInfos(
	id: string,
	ctx: { getModuleInfo: Rolldown.GetModuleInfo },
): Rolldown.ModuleInfo[] {
	// Stop at the virtual page entry: above it sit the pages map and the manifest, which runtime
	// modules (e.g. those behind astro:i18n) import, so walking further would attribute this
	// module to every page using those runtime modules. https://github.com/withastro/astro/issues/18556
	return getParentModuleInfos(id, ctx, (importer) =>
		importer.startsWith(VIRTUAL_PAGE_RESOLVED_MODULE_ID),
	).filter(moduleIsTopLevelPage);
}

/**
 * Walks up the module graph from `id`, stopping at virtual page entries and propagated asset
 * boundaries (`?astroPropagatedAssets`), and partitions the owners into top-level pages and
 * propagated asset boundaries.
 */
export function getDirectPageAndPropagatedOwners(
	id: string,
	ctx: { getModuleInfo: Rolldown.GetModuleInfo },
): { pages: Rolldown.ModuleInfo[]; propagatedIds: string[] } {
	const pages: Rolldown.ModuleInfo[] = [];
	const propagatedIds: string[] = [];
	for (const info of getParentModuleInfos(
		id,
		ctx,
		(importer) =>
			isPropagatedAssetBoundary(importer) || importer.startsWith(VIRTUAL_PAGE_RESOLVED_MODULE_ID),
	)) {
		if (isPropagatedAssetBoundary(info.id)) {
			propagatedIds.push(info.id);
		} else if (moduleIsTopLevelPage(info)) {
			pages.push(info);
		}
	}
	return { pages, propagatedIds };
}
