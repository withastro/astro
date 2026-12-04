import type { AstroPrerenderer } from '../../types/public/integrations.js';
import type { BuildInternals } from './internal.js';
import type { StaticBuildOptions } from './types.js';
import type { BuildApp } from './app.js';
import { renderForPrerender } from '../app/prerender.js';
import { StaticPaths } from '../../runtime/prerender/static-paths.js';
import { getPrerenderAppOptions, loadPrerenderApp } from './prerender-app.js';
import { PrerenderWorkerPool } from './prerender-worker-pool.js';

export interface DefaultPrerendererOptions {
	internals: BuildInternals;
	options: StaticBuildOptions;
	prerenderOutputDir: URL;
}

/**
 * Creates the prerenderer that imports the bundle in Node and renders pages, either in this
 * process or, when `build.workers` is above 1, in a pool of worker threads.
 */
export function createDefaultPrerenderer(
	defaultOptions: DefaultPrerendererOptions,
): AstroPrerenderer {
	const { options } = defaultOptions;
	let app: BuildApp | undefined;
	let pool: PrerenderWorkerPool | undefined;

	return {
		name: 'astro:default',

		async setup() {
			const appOptions = getPrerenderAppOptions(defaultOptions);
			if (options.settings.config.build.workers > 1) {
				pool = new PrerenderWorkerPool(appOptions, options);
				await pool.start();
			} else {
				app = await loadPrerenderApp(appOptions, options.logger);
			}
		},

		async getStaticPaths() {
			return pool ? pool.getStaticPaths() : new StaticPaths(app!).getAllWithMetadata();
		},

		async render(request, { routeData }) {
			return pool
				? pool.render(request, routeData)
				: renderForPrerender(app!, request, { routeData });
		},

		async teardown() {
			await pool?.close();
		},
	};
}
