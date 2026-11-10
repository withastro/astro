import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import colors from 'piccolore';
import * as vite from 'vite';
import { telemetry } from '../../events/index.js';
import { eventCliSession } from '../../events/session.js';
import {
	runHookBuildDone,
	runHookBuildStart,
	runHookConfigDone,
	runHookConfigSetup,
} from '../../integrations/hooks.js';
import type { AstroSettings, RoutesList } from '../../types/astro.js';
import type { AstroInlineConfig, RuntimeMode } from '../../types/public/config.js';
import { resolveConfig } from '../config/config.js';
import { loadOrCreateNodeLogger } from '../logger/load.js';
import { createSettings } from '../config/settings.js';
import { createVite } from '../create-vite.js';
import {
	createKey,
	getEnvironmentKey,
	hasEnvironmentKey,
} from '@astrojs/runtime/_internal/core/encryption.js';
import { AstroError, AstroErrorData } from '@astrojs/runtime/_internal/core/errors/index.js';
import type { AstroLogger } from '@astrojs/vite-plugin-router/_internal/core/logger/core.js';
import { levels, timerMessage } from '@astrojs/vite-plugin-router/_internal/core/logger/core.js';
import { createRoutesList } from '../routing/create-manifest.js';
import { getPrerenderDefault } from '../../prerender/utils.js';
import { createBuildCollections } from '../../content/build-collections.js';
import { createStorageHandles, readsSnapshotsAtRuntime } from '../../content/storage-handles.js';
import type { LoadCollectionStorageDriver } from '../../content/storage-sync.js';
import type { BuildDoneCollections } from '../../types/public/integrations.js';
import { clearContentLayerCache } from '../sync/index.js';
import { ensureProcessNodeEnv } from '../util.js';
import { toRouterConfig } from '../router-config.js';
import { createBuildHost } from './host.js';
import { collectPagesData } from '@astrojs/vite-plugin-router/_internal/core/build/page-data.js';
import { viteBuild } from '@astrojs/vite-plugin-router/_internal/core/build/static-build.js';
import {
	buildPhase,
	printBuildTimings,
	withBuildTimings,
} from '@astrojs/vite-plugin-router/_internal/core/build/timings/index.js';
import type { StaticBuildOptionsInput } from '@astrojs/vite-plugin-router/_internal/core/build/types.js';
import { getTimeStat } from '@astrojs/vite-plugin-router/_internal/core/build/util.js';
import { warnIfCspResourceFallbackShadowing, warnIfCspWithShiki } from '../messages/runtime.js';

interface BuildOptions {
	/**
	 * Output a development-based build similar to code transformed in `astro dev`. This
	 * can be useful to test build-only issues with additional debugging information included.
	 *
	 * @default false
	 */
	devOutput?: boolean;

	/**
	 * Print a summary of where the build spent its time once it finishes.
	 *
	 * @default false
	 */
	timings?: boolean;
}

/**
 * Builds your site for deployment. By default, this will generate static files and place them in a dist/ directory.
 * If SSR is enabled, this will generate the necessary server files to serve your site.
 *
 * @experimental The JavaScript API is experimental
 */
export default async function build(
	inlineConfig: AstroInlineConfig,
	options: BuildOptions = {},
): Promise<void> {
	if (options.timings) {
		return withBuildTimings(() => runBuild(inlineConfig, options));
	}
	return runBuild(inlineConfig, options);
}

async function runBuild(inlineConfig: AstroInlineConfig, options: BuildOptions): Promise<void> {
	ensureProcessNodeEnv(options.devOutput ? 'development' : 'production');
	const { userConfig, astroConfig } = await buildPhase('resolve config', () =>
		resolveConfig(inlineConfig, 'build'),
	);
	const logger = await loadOrCreateNodeLogger(astroConfig, inlineConfig ?? {});
	telemetry.record(eventCliSession('build', userConfig));

	warnIfCspWithShiki(astroConfig, logger);
	warnIfCspResourceFallbackShadowing(astroConfig, logger);

	const settings = await createSettings(
		astroConfig,
		inlineConfig.logLevel,
		fileURLToPath(astroConfig.root),
	);

	if (inlineConfig.force) {
		// isDev is always false, because it's interested in the build command, not the output type
		await clearContentLayerCache({ settings, logger, fs, isDev: false });
	}

	const builder = new AstroBuilder(settings, {
		...options,
		logger,
		mode: inlineConfig.mode ?? 'production',
		runtimeMode: options.devOutput ? 'development' : 'production',
		force: inlineConfig.force ?? false,
	});
	await builder.run();
}

interface AstroBuilderOptions extends BuildOptions {
	logger: AstroLogger;
	mode: string;
	runtimeMode: RuntimeMode;
	/**
	 * Provide a pre-built routes list to skip filesystem route scanning.
	 * Useful for testing builds with in-memory virtual modules.
	 */
	routesList?: RoutesList;
	/**
	 * Whether to run `syncInternal` during setup. Defaults to true.
	 * Set to false for in-memory builds that don't need type generation.
	 */
	sync?: boolean;
	/** Set by `astro build --force` to rebuild every page and ignore the incremental cache. */
	force?: boolean;
}

export class AstroBuilder {
	private settings: AstroSettings;
	private logger: AstroLogger;
	private mode: string;
	private runtimeMode: RuntimeMode;
	private origin: string;
	private routesList: RoutesList;
	private timer: Record<string, number>;
	private sync: boolean;
	/** Creates storage drivers, reusing the ones the content sync created. */
	private loadStorageDriver?: LoadCollectionStorageDriver;
	private force: boolean;

	constructor(settings: AstroSettings, options: AstroBuilderOptions) {
		this.mode = options.mode;
		this.runtimeMode = options.runtimeMode;
		this.settings = settings;
		this.logger = options.logger;
		this.sync = options.sync ?? true;
		this.force = options.force ?? false;
		this.origin = settings.config.site
			? new URL(settings.config.site).origin
			: `http://localhost:${settings.config.server.port}`;
		this.routesList = options.routesList ?? { routes: [] };
		this.timer = {};
	}

	/** Setup Vite and run any async setup logic that couldn't run inside of the constructor. */
	private async setup() {
		this.logger.debug('build', 'Initial setup...');
		const { logger } = this;
		this.timer.init = performance.now();
		this.settings = await runHookConfigSetup({
			settings: this.settings,
			command: 'build',
			logger: logger,
		});
		this.settings.buildOutput = getPrerenderDefault(this.settings.config) ? 'static' : 'server';

		// Skip filesystem route scanning if routesList was pre-populated (e.g. in-memory builds)
		if (this.routesList.routes.length === 0) {
			this.routesList = await buildPhase('route discovery', () =>
				createRoutesList({ settings: this.settings }, this.logger),
			);
		}

		await runHookConfigDone({ settings: this.settings, logger: logger, command: 'build' });

		// If we're building for the server, we need to ensure that an adapter is installed.
		// If the adapter installed does not support a server output, an error will be thrown when the adapter is added, so no need to check here.
		if (!this.settings.config.adapter && this.settings.buildOutput === 'server') {
			throw new AstroError(AstroErrorData.NoAdapterInstalled);
		}

		const viteConfig = await buildPhase('vite config', () =>
			createVite(
				{
					server: {
						hmr: false,
						middlewareMode: true,
					},
				},
				{
					routesList: this.routesList,
					settings: this.settings,
					logger: this.logger,
					mode: this.mode,
					command: 'build',
					sync: false,
				},
			),
		);

		if (this.sync) {
			const { syncInternal } = await import('../sync/index.js');
			const { loadStorageDriver } = await buildPhase('content sync', () =>
				syncInternal({
					mode: this.mode,
					settings: this.settings,
					logger,
					fs,
					command: 'build',
				}),
			);
			this.loadStorageDriver = loadStorageDriver;
		}

		return { viteConfig };
	}

	/** Run the build logic. build() is marked private because usage should go through ".run()" */
	private async build({ viteConfig }: { viteConfig: vite.InlineConfig }) {
		await runHookBuildStart({ settings: this.settings, logger: this.logger });
		this.validateConfig();

		this.logger.info('build', `output: ${colors.blue('"' + this.settings.config.output + '"')}`);
		this.logger.info('build', `mode: ${colors.blue('"' + this.settings.buildOutput + '"')}`);
		this.logger.info(
			'build',
			`directory: ${colors.blue(fileURLToPath(this.settings.config.outDir))}`,
		);
		if (this.settings.adapter) {
			this.logger.info('build', `adapter: ${colors.green(this.settings.adapter.name)}`);
		}
		this.logger.info('build', 'Collecting build info...');
		this.timer.loadStart = performance.now();
		// Resolving the config runs the plugins' `configResolved` hooks, where routes registered
		// with `api.astroRouter.injectRoute()` join `this.routesList`.
		await vite.resolveConfig(viteConfig, 'build');
		const { assets, allPages } = collectPagesData({
			buildOutput: this.settings.buildOutput!,
			logger: this.logger,
			manifest: this.routesList,
		});

		this.logger.debug('build', timerMessage('All pages loaded', this.timer.loadStart));

		// The names of each pages
		const pageNames: string[] = [];

		// Bundle the assets in your final build: This currently takes the HTML output
		// of every page (stored in memory) and bundles the assets pointed to on those pages.
		this.timer.buildStart = performance.now();
		this.logger.info(
			'build',
			colors.green(`✓ Completed in ${getTimeStat(this.timer.init, performance.now())}.`),
		);

		const hasKey = hasEnvironmentKey();
		const keyPromise = hasKey ? getEnvironmentKey() : createKey();

		const opts: StaticBuildOptionsInput = {
			allPages,
			config: toRouterConfig(this.settings),
			buildOutput: this.settings.buildOutput!,
			host: createBuildHost(this.settings, this.logger),
			logger: this.logger,
			routesList: this.routesList,
			runtimeMode: this.runtimeMode,
			origin: this.origin,
			pageNames,
			viteConfig,
			key: keyPromise,
			force: this.force,
		};

		const { internals, outputDirectories } = await viteBuild(opts);

		// Write any additionally generated assets to disk.
		this.timer.assetsStart = performance.now();
		Object.keys(assets).map((k) => {
			if (!assets[k]) return;
			const filePath = new URL(`file://${k}`);
			fs.mkdirSync(new URL('./', filePath), { recursive: true });
			fs.writeFileSync(filePath, assets[k], 'utf8');
			delete assets[k]; // free up memory
		});
		this.logger.debug('build', timerMessage('Additional assets copied', this.timer.assetsStart));

		if (this.settings.fontsHttpServer) {
			await new Promise<void>((resolve, reject) => {
				this.settings.fontsHttpServer!.close((err) => {
					if (err) reject(err);
					else resolve();
				});
			}).catch((err) => {
				// Server was already closed or failed to close, do not halt the build
				this.logger.debug('assets', 'Failed to close fonts HTTP server:', err);
			});
			this.settings.fontsHttpServer = null;
		}

		const routes = Object.values(allPages)
			.flat()
			.map((pageData) => pageData.route);
		const collections: BuildDoneCollections = this.settings.config.experimental.collectionMetadata
			? createBuildCollections({ fs, settings: this.settings })
			: {};
		// Builds that skip the content sync write no snapshots
		if (this.settings.config.experimental.collectionStorageDrivers && this.loadStorageDriver) {
			collections.storage = await createStorageHandles({
				fs,
				dotAstroDir: this.settings.dotAstroDir,
				loadDriver: this.loadStorageDriver,
				readAtRuntime: readsSnapshotsAtRuntime(this.settings, routes),
			});
		}

		// You're done! Time to clean up.
		await runHookBuildDone({
			settings: this.settings,
			dir: outputDirectories.client,
			pages: pageNames,
			routes,
			collections,
			logger: this.logger,
		});
		await internals.routerRegistry?.buildDone({
			dir: outputDirectories.client,
			routes,
			pages: pageNames.map((pathname) => ({ pathname })),
		});

		if (this.logger.level && levels[this.logger.level()] <= levels['info']) {
			await this.printStats({
				logger: this.logger,
				timeStart: this.timer.init,
				pageCount: pageNames.length,
				buildMode: this.settings.buildOutput!, // buildOutput is always set at this point
			});
		}
	}

	/** Build the given Astro project.  */
	async run() {
		this.settings.timer.start('Total build');

		const setupData = await buildPhase('setup', () => this.setup());
		try {
			await this.build(setupData);
		} catch (_err) {
			throw _err;
		} finally {
			this.settings.timer.end('Total build');
			// Benchmark results
			this.settings.timer.writeStats();
		}
		printBuildTimings(
			{
				root: fileURLToPath(this.settings.config.root),
				output: this.settings.buildOutput ?? this.settings.config.output,
			},
			this.logger,
		);
	}

	private validateConfig() {
		const { config } = this.settings;

		// outDir gets blown away so it can't be the root.
		if (config.outDir.toString() === config.root.toString()) {
			throw new Error(
				`the outDir cannot be the root folder. Please build to a folder such as dist.`,
			);
		}
	}

	/** Stats */
	private async printStats({
		logger,
		timeStart,
		pageCount,
		buildMode,
	}: {
		logger: AstroLogger;
		timeStart: number;
		pageCount: number;
		buildMode: AstroSettings['buildOutput'];
	}) {
		const total = getTimeStat(timeStart, performance.now());

		let messages: string[] = [];
		if (buildMode === 'static') {
			messages = [`${pageCount} page(s) built in`, colors.bold(total)];
		} else {
			messages = ['Server built in', colors.bold(total)];
		}

		logger.info('build', messages.join(' '));
		logger.info('build', `${colors.bold('Complete!')}`);
	}
}
