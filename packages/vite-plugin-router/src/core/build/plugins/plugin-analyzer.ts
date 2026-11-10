import type { Plugin as VitePlugin } from 'vite';
import type { PluginMetadata as AstroPluginMetadata } from '@astrojs/vite-plugin-astro/_internal/vite-plugin-astro/types.js';
import { removeQueryString } from '@astrojs/internal-helpers/path';
import {
	getDirectPageAndPropagatedOwners,
	getTopLevelPageModuleInfos,
} from '../../../internal/core/build/graph.js';
import type { BuildInternals } from '../../../internal/core/build/internal.js';
import {
	getPageDataByViteID,
	trackClientEntryCssOwners,
	trackClientOnlyPageDatas,
	trackHydratedComponentPageDatas,
	trackScriptPageDatas,
} from '../../../internal/core/build/internal.js';
import type { PageBuildData } from '../../../internal/core/build/types.js';
import { ASTRO_VITE_ENVIRONMENT_NAMES } from '../../../internal/core/constants.js';

export function pluginAnalyzer(internals: BuildInternals): VitePlugin {
	return {
		name: '@astro/rolldown-plugin-astro-analyzer',
		applyToEnvironment(environment) {
			return (
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.ssr ||
				environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender
			);
		},
		async generateBundle() {
			const ids = this.getModuleIds();

			for (const id of ids) {
				const info = this.getModuleInfo(id);
				if (!info?.meta?.astro) continue;

				const astro = info.meta.astro as AstroPluginMetadata['astro'];
				const hasClientEntries =
					astro.hydratedComponents.length > 0 ||
					astro.clientOnlyComponents.length > 0 ||
					astro.scripts.length > 0;
				if (!hasClientEntries) continue;

				const directOwners = getDirectPageAndPropagatedOwners(id, this);
				const directPages: PageBuildData[] = [];
				for (const pageInfo of directOwners.pages) {
					const pageData = getPageDataByViteID(internals, pageInfo.id);
					if (pageData) directPages.push(pageData);
				}

				if (astro.hydratedComponents.length) {
					const hydratedComponents: string[] = [];

					for (const c of astro.hydratedComponents) {
						const rid = c.resolvedPath ? decodeURI(c.resolvedPath) : c.specifier;
						if (internals.discoveredHydratedComponents.has(rid)) {
							const exportNames = internals.discoveredHydratedComponents.get(rid);
							exportNames?.push(c.exportName);
						} else {
							internals.discoveredHydratedComponents.set(rid, [c.exportName]);
						}
						hydratedComponents.push(rid);

						// `resolvedPath` is the raw specifier for aliased imports (e.g. `~/islands/Foo`),
						// so also track the resolved module id to match the component against chunk modules.
						const resolvedId = await this.resolve(c.specifier, id);
						if (resolvedId && resolvedId.id !== rid) {
							hydratedComponents.push(resolvedId.id);
						}
					}

					// Track which pages use each hydrated component
					for (const pageInfo of getTopLevelPageModuleInfos(id, this)) {
						const newPageData = getPageDataByViteID(internals, pageInfo.id);
						if (!newPageData) continue;

						trackHydratedComponentPageDatas(internals, newPageData, hydratedComponents);
					}
					trackClientEntryCssOwners(
						internals,
						hydratedComponents,
						directPages,
						directOwners.propagatedIds,
					);
				}

				if (astro.clientOnlyComponents.length) {
					const clientOnlys: string[] = [];

					for (const c of astro.clientOnlyComponents) {
						const cid = c.resolvedPath ? decodeURI(c.resolvedPath) : c.specifier;
						if (internals.discoveredClientOnlyComponents.has(cid)) {
							const exportNames = internals.discoveredClientOnlyComponents.get(cid);
							exportNames?.push(c.exportName);
						} else {
							internals.discoveredClientOnlyComponents.set(cid, [c.exportName]);
						}
						clientOnlys.push(cid);

						const resolvedId = await this.resolve(c.specifier, id);
						if (resolvedId) {
							clientOnlys.push(resolvedId.id);
						}
					}

					for (const pageInfo of getTopLevelPageModuleInfos(id, this)) {
						const newPageData = getPageDataByViteID(internals, pageInfo.id);
						if (!newPageData) continue;

						trackClientOnlyPageDatas(internals, newPageData, clientOnlys);
					}
					trackClientEntryCssOwners(
						internals,
						clientOnlys,
						directPages,
						directOwners.propagatedIds,
					);
				}

				// When directly rendering scripts, we don't need to group them together when bundling,
				// each script module is its own entrypoint, so we directly assign each script modules to
				// `discoveredScripts` here, which will eventually be passed as inputs of the client build.
				if (astro.scripts.length) {
					const filename = removeQueryString(id.replace('/@fs', ''));
					const scriptIds = astro.scripts.map(
						(_, i) => `${filename}?astro&type=script&index=${i}&lang.ts`,
					);

					// Assign as entrypoints for the client bundle
					for (const scriptId of scriptIds) {
						internals.discoveredScripts.add(scriptId);
					}

					// The script may import CSS, so we also have to track the pages that use this script
					for (const pageInfo of getTopLevelPageModuleInfos(id, this)) {
						const newPageData = getPageDataByViteID(internals, pageInfo.id);
						if (!newPageData) continue;

						trackScriptPageDatas(internals, newPageData, scriptIds);
					}
					trackClientEntryCssOwners(
						internals,
						scriptIds,
						directPages,
						directOwners.propagatedIds,
						true,
					);
				}
			}
		},
	};
}
