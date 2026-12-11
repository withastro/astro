import type { BuildApp } from './app.js';
import type { DefaultPrerendererOptions } from './default-prerenderer.js';
import type { BuildEnvironmentInternals, BuildEnvironmentOptions } from './environment.js';

/** What the prerender bundle needs to start, structured-cloneable so it can be sent to workers. */
export interface PrerenderAppOptions {
	entryUrl: string;
	internals: BuildEnvironmentInternals;
	settings: BuildEnvironmentOptions['settings'];
}

export function getPrerenderAppOptions({
	internals,
	options,
	prerenderOutputDir,
}: DefaultPrerendererOptions): PrerenderAppOptions {
	if (!internals.prerenderEntryFileName) {
		throw new Error(
			`Prerender entry filename not found in build internals. This is likely a bug in Astro.`,
		);
	}
	return {
		entryUrl: new URL(internals.prerenderEntryFileName, prerenderOutputDir).toString(),
		internals: {
			pagesByKeys: new Map(
				Array.from(internals.pagesByKeys, ([key, page]) => [key, { styles: page.styles }]),
			),
			entrySpecifierToBundleMap: internals.entrySpecifierToBundleMap,
		},
		settings: {
			scripts: options.settings.scripts,
			redirectPage: options.settings.config.experimental.redirectPage,
		},
	};
}

/** Imports the prerender bundle and returns its app, ready to render. */
export async function loadPrerenderApp(
	{ entryUrl, internals, settings }: PrerenderAppOptions,
	logger: BuildEnvironmentOptions['logger'],
): Promise<BuildApp> {
	const { app } = (await import(entryUrl)) as { app: BuildApp };
	app.setInternals(internals);
	app.setOptions({ settings, logger });
	// Rebuilds in one process reuse the cached module, and its stale static paths.
	app.routeCache.clearAll();
	return app;
}
