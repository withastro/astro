import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	getDirectPageAndPropagatedOwners,
	getTopLevelPageModuleInfos,
} from '@astrojs/vite-plugin-router/_internal/core/build/graph.js';
import { VIRTUAL_PAGE_RESOLVED_MODULE_ID } from '@astrojs/vite-plugin-router/_internal/vite-plugin-pages/const.js';

describe('getTopLevelPageModuleInfos', () => {
	it('attributes components to their owning page and stops before virtual page manifest links', () => {
		const page1Id = '/src/pages/admin.astro';
		const page2Id = '/src/pages/index.astro';
		const componentId = '/src/components/Studio.tsx';

		const virtualPage1Id = `${VIRTUAL_PAGE_RESOLVED_MODULE_ID}src/pages/admin.astro`;
		const virtualPage2Id = `${VIRTUAL_PAGE_RESOLVED_MODULE_ID}src/pages/index.astro`;
		const virtualPagesId = '\0virtual:astro:pages';
		const virtualManifestId = '\0virtual:astro:manifest';
		const runtimeI18nId = '/node_modules/astro/dist/virtual-modules/i18n.js';

		const moduleGraph: Record<
			string,
			{ id: string; importers: string[]; dynamicImporters: string[] }
		> = {
			[componentId]: {
				id: componentId,
				importers: [page1Id],
				dynamicImporters: [],
			},
			[page1Id]: {
				id: page1Id,
				importers: [virtualPage1Id],
				dynamicImporters: [],
			},
			[virtualPage1Id]: {
				id: virtualPage1Id,
				importers: [virtualPagesId],
				dynamicImporters: [],
			},
			[virtualPagesId]: {
				id: virtualPagesId,
				importers: [virtualManifestId],
				dynamicImporters: [],
			},
			[virtualManifestId]: {
				id: virtualManifestId,
				importers: [runtimeI18nId],
				dynamicImporters: [],
			},
			[runtimeI18nId]: {
				id: runtimeI18nId,
				importers: [page2Id],
				dynamicImporters: [],
			},
			[page2Id]: {
				id: page2Id,
				importers: [virtualPage2Id],
				dynamicImporters: [],
			},
			[virtualPage2Id]: {
				id: virtualPage2Id,
				importers: [virtualPagesId],
				dynamicImporters: [],
			},
		};

		const ctx = {
			getModuleInfo(id: string) {
				const mod = moduleGraph[id];
				if (!mod) return null;
				return {
					id: mod.id,
					importers: mod.importers,
					dynamicImporters: mod.dynamicImporters,
					importedIds: [],
					dynamicallyImportedIds: [],
				} as any;
			},
		};

		const pages = getTopLevelPageModuleInfos(componentId, ctx);
		assert.equal(pages.length, 1);
		assert.equal(pages[0]?.id, page1Id);
	});
});

describe('getDirectPageAndPropagatedOwners', () => {
	it('stops at propagated asset boundaries without leaking to pages importing astro:content', () => {
		const mdxId = '/src/posts/post.mdx';
		const propagatedId = '/src/posts/post.mdx?astroPropagatedAssets';
		const contentModulesId = '\0virtual:astro:content-modules';
		const postPageId = '/src/pages/post.astro';
		const listPageId = '/src/pages/list.astro';

		const moduleGraph: Record<
			string,
			{ id: string; importers: string[]; dynamicImporters: string[] }
		> = {
			[mdxId]: { id: mdxId, importers: [], dynamicImporters: [propagatedId] },
			[propagatedId]: { id: propagatedId, importers: [], dynamicImporters: [contentModulesId] },
			[contentModulesId]: {
				id: contentModulesId,
				importers: [postPageId, listPageId],
				dynamicImporters: [],
			},
			[postPageId]: {
				id: postPageId,
				importers: [`${VIRTUAL_PAGE_RESOLVED_MODULE_ID}src/pages/post.astro`],
				dynamicImporters: [],
			},
			[listPageId]: {
				id: listPageId,
				importers: [`${VIRTUAL_PAGE_RESOLVED_MODULE_ID}src/pages/list.astro`],
				dynamicImporters: [],
			},
		};

		const ctx = {
			getModuleInfo(id: string) {
				const mod = moduleGraph[id];
				if (!mod) return null;
				return {
					...mod,
					importedIds: [],
					dynamicallyImportedIds: [],
				} as any;
			},
		};

		const result = getDirectPageAndPropagatedOwners(mdxId, ctx);
		assert.deepEqual(result.pages, []);
		assert.deepEqual(result.propagatedIds, [propagatedId]);
	});

	it('returns both direct pages and propagated boundaries when a component is shared', () => {
		const sharedAstroId = '/src/components/Card.astro';
		const directPageId = '/src/pages/about.astro';
		const mdxId = '/src/posts/post.mdx';
		const propagatedId = '/src/posts/post.mdx?astroPropagatedAssets';

		const moduleGraph: Record<
			string,
			{ id: string; importers: string[]; dynamicImporters: string[] }
		> = {
			[sharedAstroId]: {
				id: sharedAstroId,
				importers: [directPageId, mdxId],
				dynamicImporters: [],
			},
			[directPageId]: {
				id: directPageId,
				importers: [`${VIRTUAL_PAGE_RESOLVED_MODULE_ID}src/pages/about.astro`],
				dynamicImporters: [],
			},
			[mdxId]: { id: mdxId, importers: [], dynamicImporters: [propagatedId] },
			[propagatedId]: { id: propagatedId, importers: [], dynamicImporters: [] },
		};

		const ctx = {
			getModuleInfo(id: string) {
				const mod = moduleGraph[id];
				if (!mod) return null;
				return {
					...mod,
					importedIds: [],
					dynamicallyImportedIds: [],
				} as any;
			},
		};

		const result = getDirectPageAndPropagatedOwners(sharedAstroId, ctx);
		assert.deepEqual(
			result.pages.map((p) => p.id),
			[directPageId],
		);
		assert.deepEqual(result.propagatedIds, [propagatedId]);
	});
});
