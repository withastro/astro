import nodeFs from 'node:fs';

import { recordTiming, time } from '@astrojs/internal-helpers/timings';
import PLimit from 'p-limit';
import colors from 'piccolore';
import type { ViteBuilder } from 'vite';
import { removeTrailingForwardSlash, trimSlashes } from '@astrojs/internal-helpers/path';
import type {
	PathWithRoute,
	Prerenderer,
	PrerenderPathMetadata,
	PrerenderPathRestoredContext,
	PrerenderResult,
	StaticPathsMetadata,
} from '../../../index.js';
import type { AstroLogger } from '../logger/core.js';
import type { RouteData, SSRError } from '../../../index.js';
import { ensureAsyncRenderScope } from '@astrojs/runtime/_internal/core/render-scope/node-scope.js';
import type { RenderCollectors } from '@astrojs/runtime/_internal/core/render-scope/scope.js';
import { AstroError, AstroErrorData } from '@astrojs/runtime/_internal/core/errors/index.js';
import { getRedirectLocationOrThrow } from '../redirects/index.js';
import { createRequest } from '../../../core/request.js';
import { hasMetaRefreshTo, redirectTemplate } from '../routing/3xx.js';
import { routeIsRedirect } from '../routing/helpers.js';
import { getOutputFilename } from '../output-filename.js';
import { getOutFile, getOutFolder, getUrlForPath } from './common.js';
import { createDefaultPrerenderer } from '../../../core/build/default-prerenderer.js';
import {
	createParallelPrerenderer,
	type ParallelPrerenderer,
} from '../../../core/build/parallel-prerenderer.js';
import { makePageDataKey } from '../../../core/build/plugins/util.js';
import type { IncrementalBuildCache } from './incremental.js';
import { isPrunedContentEntryError } from './incremental-content-prune.js';
import { type BuildInternals, hasPrerenderedPages } from './internal.js';
import { buildPhase } from './timings/index.js';
import type { RouteToHeaders, StaticBuildOptions } from './types.js';
import { getTimeStat, shouldAppendForwardSlash } from './util.js';

export async function generatePages(
	options: StaticBuildOptions,
	internals: BuildInternals,
	prerenderOutputDir: URL,
	builder: ViteBuilder,
) {
	// Collects images resolved outside of any render, e.g. at module top level.
	const buildCollectors: RenderCollectors = {
		staticImages: [],
		referencedImages: new Set(),
	};
	return ensureAsyncRenderScope().run(buildCollectors, () =>
		generatePagesInBuildScope(options, internals, prerenderOutputDir, builder, buildCollectors),
	);
}

async function generatePagesInBuildScope(
	options: StaticBuildOptions,
	internals: BuildInternals,
	prerenderOutputDir: URL,
	builder: ViteBuilder,
	buildCollectors: RenderCollectors,
) {
	const generatePagesTimer = performance.now();
	const hasPagesToGenerate = hasPrerenderedPages(internals);
	const routerRegistry = internals.routerRegistry!;

	// Exit early when no prerendered pages were discovered to avoid setting up
	// and tearing down the prerenderer for an empty set of routes.
	if (!hasPagesToGenerate) {
		await routerRegistry.prerenderDone({
			prerenderer: undefined,
			metadata: [],
			builder,
			outputDirectories: options.outputDirectories,
		});
		return;
	}

	const ssr = options.buildOutput === 'server';
	const logger = options.logger;
	// Image records and other per-path data, read back by `onPrerenderDone()` callbacks.
	const prerenderMetadata: Partial<PrerenderPathMetadata>[] = [];
	const collectMetadata = (metadata: StaticPathsMetadata | undefined) => {
		// The image entries are the ones `PrerenderPathMetadata` declares.
		if (metadata) prerenderMetadata.push(metadata as Partial<PrerenderPathMetadata>);
	};

	// Get or create the prerenderer
	let prerenderer: Prerenderer;
	let parallelPrerenderer: ParallelPrerenderer | undefined;
	const hostPrerenderer = options.host.prerenderer;
	if (!hostPrerenderer && options.host.parallelPrerender) {
		prerenderer = parallelPrerenderer = createParallelPrerenderer({
			internals,
			options,
			prerenderOutputDir,
		});
	} else if (!hostPrerenderer) {
		// No custom prerenderer - create default
		prerenderer = createDefaultPrerenderer({ internals, options, prerenderOutputDir });
	} else if (typeof hostPrerenderer === 'function') {
		// Factory function - create default and pass it
		const defaultPrerenderer = createDefaultPrerenderer({
			internals,
			options,
			prerenderOutputDir,
		});
		prerenderer = hostPrerenderer(defaultPrerenderer, {
			outputDirectories: options.outputDirectories,
		});
	} else {
		// Direct prerenderer object - use as-is
		prerenderer = hostPrerenderer;
	}
	if (hostPrerenderer && options.host.parallelPrerender) {
		logger.warn(
			'build',
			`\`experimental.parallelPrerender\` is not supported by the "${prerenderer.name}" prerenderer and will be ignored.`,
		);
	}

	// Set up the prerenderer
	await buildPhase('prerenderer setup', async () => prerenderer.setup?.());

	const verb = ssr ? 'prerendering' : 'generating';
	logger.info('SKIP_FORMAT', `\n${colors.bgGreen(colors.black(` ${verb} static routes `))}`);
	const routeToHeaders: RouteToHeaders = new Map();

	// Incremental build support
	const cache = await options.host.loadIncrementalCache(internals, options);
	// Content entries rendered by paths without a cache key, which re-render on every build.
	const unkeyedContentEntries = new Set<string>();

	try {
		// Get all static paths with their routes from the prerenderer
		const staticPaths = await buildPhase('static paths', () => prerenderer.getStaticPaths());
		let pathsWithRoutes: PathWithRoute[];
		if (Array.isArray(staticPaths)) {
			pathsWithRoutes = staticPaths;
		} else {
			pathsWithRoutes = staticPaths.paths;
			collectMetadata(staticPaths.metadata);
			for (const key of staticPaths.metadata?.contentEntryKeys ?? []) {
				unkeyedContentEntries.add(key);
			}
		}

		// Filter paths for conflicts (same path from multiple routes)
		const { config, host } = options;
		// Maps each normalized pathname to the route that first claimed it,
		// so conflict warnings identify the actual winning route.
		const builtPaths = new Map<string, RouteData>();
		const filteredPaths: typeof pathsWithRoutes = [];
		const fallbackPaths: typeof pathsWithRoutes = [];
		for (const pathWithRoute of pathsWithRoutes) {
			const { pathname, route } = pathWithRoute;
			if (route.prerender) host.validatePrerenderedRoute(route);

			const normalized = removeTrailingForwardSlash(pathname);

			// Path hasn't been built yet, include it
			if (!builtPaths.has(normalized)) {
				builtPaths.set(normalized, route);
			} else {
				// Path was already built by another route (or a duplicate from the same route).
				const winningRoute = builtPaths.get(normalized)!;

				// Warn or error based on config.
				if (host.prerenderConflictBehavior === 'error') {
					throw new AstroError({
						...AstroErrorData.PrerenderRouteConflict,
						message: AstroErrorData.PrerenderRouteConflict.message(
							winningRoute.route,
							route.route,
							normalized,
						),
						hint: AstroErrorData.PrerenderRouteConflict.hint(winningRoute.route, route.route),
					});
				} else if (host.prerenderConflictBehavior === 'warn') {
					const msg = AstroErrorData.PrerenderRouteConflict.message(
						winningRoute.route,
						route.route,
						normalized,
					);
					logger.warn('build', msg);
				}
				continue;
			}

			const paths = route.type === 'fallback' ? fallbackPaths : filteredPaths;
			paths.push(pathWithRoute);
		}
		const generationPhases = [filteredPaths, fallbackPaths];

		// Generate each path
		const generationConcurrency = parallelPrerenderer
			? parallelPrerenderer.workerCount * config.build.concurrency
			: config.build.concurrency;
		if (generationConcurrency > 1) {
			const limit = PLimit(generationConcurrency);
			// Process in batches to avoid V8's Promise.all element limit, which is around ~123k items
			//
			// NOTE: ideally we could consider an iterator to avoid the batching limitation
			const BATCH_SIZE = 100_000;
			for (const paths of generationPhases) {
				for (let i = 0; i < paths.length; i += BATCH_SIZE) {
					const promises = paths
						.slice(i, i + BATCH_SIZE)
						.map(({ pathname, route, cacheKey }) =>
							limit(() =>
								generatePathWithPrerenderer(
									prerenderer,
									pathname,
									route,
									options,
									internals,
									routeToHeaders,
									logger,
									cache,
									cacheKey,
									collectMetadata,
									unkeyedContentEntries,
								),
							),
						);
					await Promise.all(promises);
				}
			}
		} else {
			for (const paths of generationPhases) {
				for (const { pathname, route, cacheKey } of paths) {
					await generatePathWithPrerenderer(
						prerenderer,
						pathname,
						route,
						options,
						internals,
						routeToHeaders,
						logger,
						cache,
						cacheKey,
						collectMetadata,
						unkeyedContentEntries,
					);
				}
			}
		}

		if (parallelPrerenderer) {
			collectMetadata(await parallelPrerenderer.finish());
		}

		// After generation, propagate distURL from the deserialized routes (used during generation)
		// back to the original routes in allPages. The prerenderer operates on deserialized route
		// objects (reconstructed from the serialized manifest), so distURL mutations during generation
		// don't affect the original route objects that are later passed to the astro:build:done hook.
		for (const paths of generationPhases) {
			for (const { route: generatedRoute } of paths) {
				if (generatedRoute.distURL && generatedRoute.distURL.length > 0) {
					const pageData =
						options.allPages[makePageDataKey(generatedRoute.route, generatedRoute.component)];
					if (pageData) {
						pageData.route.distURL = generatedRoute.distURL;
					}
				}
			}
		}

		// Incremental build: prune stale cache copies and write the new manifest.
		// dist/ is regenerated in full each build, so a file in the output directory
		// was always produced by this build and must never be deleted here. Only the
		// persistent cache copies of paths that are no longer keyed are pruned.
		if (cache) {
			const orphans = cache.findOrphanedFiles();
			// `deleteOutputFile` uses `rm({ force: true })`, so a missing file never
			// throws. A throw here is a real failure (permissions, locked file), so
			// surface it and count only the copies actually removed.
			let pruned = 0;
			for (const orphanFile of orphans) {
				try {
					await cache.deleteOutputFile(orphanFile);
					pruned++;
				} catch (err) {
					logger.warn(
						'build',
						`Could not prune stale incremental cache file ${orphanFile}: ${err}`,
					);
				}
			}
			if (pruned > 0) {
				logger.info('build', `Pruned ${pruned} stale file(s) from the incremental cache.`);
			}
			cache.writeManifest();
			await options.host.saveIncrementalCache?.(internals, unkeyedContentEntries);
		}

		collectMetadata({
			staticImages: buildCollectors.staticImages!,
			referencedImages: [...buildCollectors.referencedImages!],
		});

		logger.info(
			null,
			colors.green(`✓ Completed in ${getTimeStat(generatePagesTimer, performance.now())}.\n`),
		);

		// Runs before teardown: callbacks may read from the prerenderer (`collectStaticImages`).
		await routerRegistry.prerenderDone({
			prerenderer,
			metadata: prerenderMetadata,
			builder,
			outputDirectories: options.outputDirectories,
		});
	} finally {
		// Always teardown to avoid leaking adapter resources when generation fails.
		await prerenderer.teardown?.();
	}

	await options.host.onGenerated(routeToHeaders, options.outputDirectories.client);
}

const THRESHOLD_SLOW_RENDER_TIME_MS = 500;

/**
 * The result of rendering a single path, ready to be written to the filesystem.
 * `null` means no file should be written (empty body, redirect skipped, or a file with the
 * same output path already exists in `publicDir`).
 */
export interface RenderPathResult {
	body: string | Uint8Array;
	outFile: URL;
	outFolder: URL;
	/** Incremental-build metadata the prerenderer reported for this page, if any. */
	metadata?: PrerenderResult['metadata'];
}

/**
 * Resolves a prerenderer's `render()` return value into its widened form. A
 * prerenderer may return a bare `Response` or a {@link PrerenderResult}; this
 * yields a `PrerenderResult` either way so callers handle a single shape.
 */
function normalizePrerenderResult(result: Response | PrerenderResult): PrerenderResult {
	return result instanceof Response ? { response: result } : result;
}

interface RenderToPathPayload {
	prerenderer: Prerenderer;
	pathname: string;
	route: RouteData;
	options: StaticBuildOptions;
	routeToHeaders?: RouteToHeaders;
	logger: AstroLogger;
}

/**
 * Renders a single prerendered path to an in-memory result.
 *
 * This function is intentionally free of filesystem writes — it only calls
 * `prerenderer.render()` and computes output paths.  The caller is responsible
 * for persisting the returned `body` to disk (or any other destination).
 *
 * Returning `null` signals that no output file should be created for this path:
 * - the response body was empty
 * - the redirect was suppressed by `config.build.redirects`
 * - a file with the same output path already exists in `publicDir` (public files
 *   take priority over generated pages, so the generated page is skipped)
 *
 * @param params
 * @param params.prerenderer    - The prerenderer used to obtain a `Response` for the path.
 * @param params.pathname       - The URL pathname being rendered (e.g. `/about`).
 * @param params.route          - Route data for the page being rendered.
 * @param params.options        - Build options; `options.fsMod` is used to check whether a
 *                                file already exists in `publicDir` at the output path.
 * @param [params.routeToHeaders=new Map()] - Mutable map populated with response headers when
 *                                the adapter requests static-header tracking. Callers that do
 *                                not need to inspect the headers after the call can omit this.
 * @param params.logger         - Logger instance.
 */
export async function renderPath({
	prerenderer,
	pathname,
	route,
	options,
	routeToHeaders = new Map(),
	logger,
}: RenderToPathPayload): Promise<RenderPathResult | null> {
	const { config } = options;

	// Do not render the fallback route if there is already a translated page
	// with the same path
	if (route.type === 'fallback' && route.pathname !== '/') {
		if (
			options.routesList.routes.some((routeData) => {
				if (routeData.pattern.test(pathname)) {
					// Check if we've matched a dynamic route
					if (routeData.params && routeData.params.length !== 0) {
						// Make sure the pathname matches an entry in distURL
						if (
							routeData.distURL &&
							!routeData.distURL.find(
								(url) =>
									url.href
										.replace(options.outputDirectories.client.toString(), '')
										.replace(/(?:\/index\.html|\.html)$/, '') === trimSlashes(pathname),
							)
						) {
							return false;
						}
					}
					// Route matches
					return true;
				} else {
					return false;
				}
			})
		) {
			return null;
		}
	}

	// Build the request URL
	const url = getUrlForPath(
		pathname,
		config.base,
		options.origin,
		config.build.format,
		config.trailingSlash,
		route.type,
		route.isIndex,
	);

	const request = createRequest({
		url,
		headers: new Headers(),
		logger,
		isPrerendered: true,
		routePattern: route.component,
	});

	// Render using the prerenderer
	let response: Response;
	let metadata: PrerenderResult['metadata'];
	try {
		const rendered = normalizePrerenderResult(
			await time('page-render', pathname, () =>
				prerenderer.render(request, { routeData: route, collectMetadata: true }),
			),
		);
		response = rendered.response;
		metadata = rendered.metadata;
	} catch (err) {
		if (isPrunedContentEntryError(err)) {
			throw err;
		}
		logger.error('build', `Caught error rendering ${pathname}: ${err}`);
		if (err && !AstroError.is(err) && !(err as SSRError).id && typeof err === 'object') {
			(err as SSRError).id = route.component;
		}
		throw err;
	}

	// Handle the response
	let body: string | Uint8Array;
	const responseHeaders = response.headers;

	if (response.status >= 300 && response.status < 400) {
		// Handle redirects
		if (routeIsRedirect(route) && !config.build.redirects) {
			return null;
		}
		const locationSite = getRedirectLocationOrThrow(responseHeaders);
		const siteURL = config.site;
		const location = siteURL ? new URL(locationSite, siteURL) : locationSite;
		const fromPath = new URL(request.url).pathname;
		// A body on a redirect means `src/pages/3xx.astro` rendered one
		// (`experimental.redirectPage`); it already honors `compressHTML` through
		// the normal page renderer.
		if (response.body) {
			body = await response.text();
			if (!hasMetaRefreshTo(body, locationSite)) {
				logger.warn(
					'redirects',
					`\`src/pages/3xx.astro\` rendered the redirect from \`${fromPath}\` to \`${locationSite}\` without a matching \`<meta http-equiv="refresh" content="...;url=${locationSite}">\` tag. A static build sends no \`Location\` header, so visitors will not be redirected.`,
				);
			}
		} else {
			body = redirectTemplate({
				status: response.status,
				absoluteLocation: location,
				relativeLocation: locationSite,
				from: fromPath,
			});
			if (config.compressHTML) {
				body = body.replaceAll('\n', '');
			}
		}
		if (route.type !== 'redirect') {
			route.redirect = location.toString();
		}
	} else {
		if (!response.body) {
			if (response.status >= 400) {
				logger.warn(
					'build',
					`Skipped writing \`${pathname}\`: the page responded with status ${response.status} and an empty body.`,
				);
			}
			return null;
		}
		body = Buffer.from(await response.arrayBuffer());
	}

	// Compute output paths
	const encodedPath = encodeURI(pathname);
	const outFolder = getOutFolder({
		outRoot: options.outputDirectories.client,
		buildFormat: config.build.format,
		pathname: encodedPath,
		routeData: route,
	});
	const outFile = getOutFile(config.build.format, outFolder, encodedPath, route);
	if (route.distURL) {
		route.distURL.push(outFile);
	} else {
		route.distURL = [outFile];
	}

	// Track headers for static headers feature
	if (options.host.adapter?.adapterFeatures?.staticHeaders) {
		routeToHeaders.set(pathname, { headers: responseHeaders, route });
	}

	// Public files take priority over generated routes
	if (
		checkPublicConflict({
			outFile,
			route,
			outRoot: options.outputDirectories.client,
			publicDir: config.publicDir,
			logger,
		})
	) {
		return null;
	}

	return { body, outFile, outFolder, metadata };
}

/**
 * Generate a single path using the prerenderer interface.
 * Orchestrates rendering via `renderPath()` and writes the result to the filesystem.
 */
async function generatePathWithPrerenderer(
	prerenderer: Prerenderer,
	pathname: string,
	route: RouteData,
	options: StaticBuildOptions,
	internals: BuildInternals,
	routeToHeaders: RouteToHeaders,
	logger: AstroLogger,
	cache: IncrementalBuildCache | null,
	cacheKey: string | undefined,
	collectMetadata: (metadata: StaticPathsMetadata | undefined) => void,
	unkeyedContentEntries: Set<string>,
): Promise<void> {
	const timeStart = performance.now();
	const { config } = options;

	const filePath = getOutputFilename(config.build.format, pathname, route);

	// Compute the output file path (needed for both skip check and recording)
	const encodedPath = encodeURI(pathname);
	const outFolder = getOutFolder({
		outRoot: options.outputDirectories.client,
		buildFormat: config.build.format,
		pathname: encodedPath,
		routeData: route,
	});
	const outFile = getOutFile(config.build.format, outFolder, encodedPath, route);
	// Relative path from the resolved client output directory for cache storage
	const relativeOutFile = outFile.href.slice(options.outputDirectories.client.href.length);

	// Look up the dependency hash for this route
	const dependencyHash = internals.pageDependencyHashes?.get(route.component) ?? '';
	const hasServerIsland = internals.serverIslandPageComponents?.has(route.component) ?? false;

	// Incremental build: check if we can skip this path
	if (
		cacheKey !== undefined &&
		cache?.canSkip(route.component, pathname, dependencyHash, cacheKey, hasServerIsland)
	) {
		const existsInDist = nodeFs.existsSync(outFile);
		const restored = !existsInDist && (await cache.restoreOutputFile(relativeOutFile, outFile));

		if (existsInDist || restored) {
			// The page is not rendered, so its optimized-image transforms are never
			// re-registered. Replay them into the static image list so the asset pipeline
			// still emits the images its restored HTML references.
			const restoredImages = cache.previousStaticImages(route.component, pathname);
			const restoredReferencedImages = cache.previousReferencedImages(route.component, pathname);
			internals.routerRegistry!.prerenderPathRestored({
				pathname,
				route,
				// The image entries are the ones `PrerenderPathMetadata` declares.
				metadata: {
					staticImages: restoredImages,
					referencedImages: restoredReferencedImages,
				} as PrerenderPathRestoredContext['metadata'],
			});

			// Likewise, the route contributes no response headers when it is not
			// rendered. Replay them so a `staticHeaders` adapter still writes this
			// route into its headers file.
			const restoredHeaders = cache.previousHeaders(route.component, pathname);
			if (restoredHeaders && options.host.adapter?.adapterFeatures?.staticHeaders) {
				routeToHeaders.set(pathname, { headers: new Headers(restoredHeaders), route });
			}

			// Record in the new cache so orphan detection knows this path is still alive,
			// carrying forward the content entries, image metadata, and headers the path
			// resolved last build.
			cache.record(
				route.component,
				dependencyHash,
				pathname,
				cacheKey,
				relativeOutFile,
				cache.previousContentEntryKeys(route.component, pathname),
				restoredImages,
				restoredReferencedImages,
				restoredHeaders,
			);

			// Track page name for stats even when skipped
			if (route.type === 'page') {
				addPageName(pathname, options);
			}

			// Track distURL for the route even when skipped
			if (route.distURL) {
				route.distURL.push(outFile);
			} else {
				route.distURL = [outFile];
			}

			logger.info(null, `  ${colors.green('├─')} ${colors.dim(filePath)}`, false);
			logger.info(
				'SKIP_FORMAT',
				restored ? ` ${colors.green('(restored)')}` : ` ${colors.green('(cached)')}`,
			);
			recordPageTiming(pathname, route, timeStart, true);
			return;
		}
	}

	logger.info(null, `  ${colors.blue('├─')} ${colors.dim(filePath)}`, false);

	// Track page name for stats
	if (route.type === 'page') {
		addPageName(pathname, options);
	}

	// The prerenderer collects the content
	// entries and image transforms resolved while rendering this path in its own
	// runtime and reports them on the render's metadata, so they can be folded
	// into the path's cache entry and replayed when the path is skipped on a
	// later build.
	const result = await renderPath({
		prerenderer,
		pathname,
		route,
		options,
		routeToHeaders,
		logger,
	});
	collectMetadata(result?.metadata);
	const contentEntryKeys = result?.metadata?.contentEntryKeys;
	const staticImages = result?.metadata?.staticImages;
	const referencedImages = result?.metadata?.referencedImages;
	// Headers are collected only for `staticHeaders` adapters (see `renderPath`).
	// Persist them so a skipped path can replay its route into the headers file.
	const headers = cache ? [...(routeToHeaders.get(pathname)?.headers ?? [])] : undefined;

	if (!result) {
		// A path that produced no output this build is deliberately not recorded.
		// A stale cache copy from a build where it did produce output would
		// otherwise be kept (the path is still keyed) and restored on a later skip,
		// resurrecting output the path no longer emits. Leaving it unrecorded makes
		// `findOrphanedFiles` prune that copy and forces a re-render next build.
		logRenderTime(logger, timeStart, true);
		recordPageTiming(pathname, route, timeStart, false);
		return;
	}

	await nodeFs.promises.mkdir(result.outFolder, { recursive: true });
	await nodeFs.promises.writeFile(result.outFile, result.body);

	// Without a cache key or render metadata, the path cannot be skipped safely.
	if (cache && cacheKey !== undefined && result.metadata !== undefined) {
		await cache.writeOutputFile(relativeOutFile, result.body);
		cache.record(
			route.component,
			dependencyHash,
			pathname,
			cacheKey,
			relativeOutFile,
			contentEntryKeys,
			staticImages,
			referencedImages,
			headers,
		);
	} else if (cache && contentEntryKeys?.length) {
		// Unkeyed routes re-render every build, so pin any content entries they render.
		for (const key of contentEntryKeys) {
			unkeyedContentEntries.add(key);
		}
	}

	logRenderTime(logger, timeStart, false);
	recordPageTiming(pathname, route, timeStart, false);
}

function recordPageTiming(pathname: string, route: RouteData, timeStart: number, cached: boolean) {
	recordTiming('page', pathname, performance.now() - timeStart, { route: route.route, cached });
}

function logRenderTime(logger: AstroLogger, timeStart: number, notCreated: boolean) {
	const timeEnd = performance.now();
	const isSlow = timeEnd - timeStart > THRESHOLD_SLOW_RENDER_TIME_MS;
	const timeIncrease = (isSlow ? colors.red : colors.dim)(`(+${getTimeStat(timeStart, timeEnd)})`);
	const notCreatedMsg = notCreated
		? colors.yellow('(file not created, response body was empty)')
		: '';
	logger.info('SKIP_FORMAT', ` ${timeIncrease} ${notCreatedMsg}`);
}

function addPageName(pathname: string, opts: StaticBuildOptions): void {
	const trailingSlash = opts.config.trailingSlash;
	const buildFormat = opts.config.build.format;
	const pageName = shouldAppendForwardSlash(trailingSlash, buildFormat)
		? pathname.replace(/\/?$/, '/').replace(/^\//, '')
		: pathname.replace(/^\//, '');
	opts.pageNames.push(pageName);
}

/**
 * Check if a file exists in the public directory that would conflict with the output file.
 * Public files take priority over generated routes. Returns true if there's a conflict.
 */
function checkPublicConflict({
	outFile,
	route,
	outRoot,
	publicDir,
	logger,
}: {
	outFile: URL;
	route: RouteData;
	outRoot: URL;
	publicDir: URL;
	logger: AstroLogger;
}): boolean {
	// Compute the relative path by comparing URL hrefs directly to avoid
	// fileURLToPath issues with encoded characters like %2F.
	const relativePath = outFile.href.slice(outRoot.href.length);
	const publicFileUrl = new URL(relativePath, publicDir);
	if (nodeFs.existsSync(publicFileUrl)) {
		logger.warn(
			'build',
			`Skipping ${route.component} because a file with the same name exists in the public folder: ${relativePath}`,
		);
		return true;
	}
	return false;
}
