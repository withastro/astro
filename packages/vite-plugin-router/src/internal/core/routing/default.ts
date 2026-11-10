import type { ComponentInstance } from '../../../index.js';
import type { SSRManifest } from '../app/types.js';
import { DEFAULT_404_COMPONENT } from '../constants.js';
import { createManifestMemo } from '../manifest/memo.js';
import {
	createEndpoint as createServerIslandEndpoint,
	SERVER_ISLAND_COMPONENT,
	getServerIslandRoute,
} from '../server-islands/endpoint.js';
import {
	DEFAULT_404_ROUTE,
	default404Instance,
} from '../../../core/routing/internal/astro-designed-error-pages.js';

export interface DefaultRouteParams {
	instance: ComponentInstance;
	matchesComponent(filePath: URL): boolean;
	route: string;
	component: string;
}

export const DEFAULT_COMPONENTS = [DEFAULT_404_COMPONENT, SERVER_ISLAND_COMPONENT];

export function createDefaultRoutes(manifest: SSRManifest): DefaultRouteParams[] {
	const root = manifest.rootDir;
	return [
		{
			instance: default404Instance,
			matchesComponent: (filePath) => filePath.href === new URL(DEFAULT_404_COMPONENT, root).href,
			route: DEFAULT_404_ROUTE.route,
			component: DEFAULT_404_COMPONENT,
		},
		{
			instance: createServerIslandEndpoint(manifest),
			matchesComponent: (filePath) => filePath.href === new URL(SERVER_ISLAND_COMPONENT, root).href,
			route: getServerIslandRoute(manifest.serverIslandRoutePrefix),
			component: SERVER_ISLAND_COMPONENT,
		},
	];
}

const defaultRoutesMemo = createManifestMemo(createDefaultRoutes);

/** The built-in internal routes for a manifest, derived once per manifest. */
export function getDefaultRoutes(manifest: SSRManifest): DefaultRouteParams[] {
	return defaultRoutesMemo.get(manifest);
}
