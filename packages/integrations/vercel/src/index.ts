import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { emptyDir, removeDir, writeJson } from '@astrojs/internal-helpers/fs';
import {
	getTransformedRoutes,
	normalizeRoutes,
	type Route,
	type RouteWithSrc,
} from '@vercel/routing-utils';
import type {
	AstroAdapter,
	AstroConfig,
	AstroIntegration,
	AstroIntegrationLogger,
	HookParameters,
	IntegrationResolvedRoute,
	MiddlewareMode,
	RouteToHeaders,
} from 'astro';
import { AstroError } from 'astro/errors';
import { globSync } from 'tinyglobby';
import {
	type DevImageService,
	getAstroImageConfig,
	getDefaultImageConfig,
	type VercelImageConfig,
	type RemotePattern,
} from './image/shared.js';
import { copyDependenciesToFunction } from './lib/nft.js';
import { escapeRegex, getRedirects } from './lib/redirects.js';
import {
	getInjectableWebAnalyticsContent,
	type VercelWebAnalyticsConfig,
} from './lib/web-analytics.js';
import {
	ASTRO_LOCALS_HEADER,
	ASTRO_MIDDLEWARE_SECRET_HEADER,
	ASTRO_PATH_HEADER,
	ASTRO_PATH_PARAM,
	ASTRO_PATH_TOKEN_PARAM,
	NODE_PATH,
} from './serverless/constants.js';
import { generateEdgeMiddleware, type IsrForwarding } from './serverless/middleware.js';
import { createConfigPlugin } from './vite-plugin-config.js';

const PACKAGE_NAME = '@astrojs/vercel';

export {
	ASTRO_LOCALS_HEADER,
	ASTRO_MIDDLEWARE_SECRET_HEADER,
	ASTRO_PATH_HEADER,
	ASTRO_PATH_PARAM,
	ASTRO_PATH_TOKEN_PARAM,
	NODE_PATH,
};
export const VERCEL_EDGE_MIDDLEWARE_FILE = 'vercel-edge-middleware';
const MIDDLEWARE_PATH = '_middleware';

// Unlike serverless and edge functions, ISR functions are not passed the
// original path, so the route rewrite's `dest` carries it via a regex capture
// group reference. Vercel's router substitutes `$1`–`$9` and `$<letters>`, but
// not `$0`, so each ISR route's `src` pattern is wrapped in an outer capture
// group (see `wrapPatternInCaptureGroup`) and referenced as `$1` here. See
// https://github.com/withastro/astro/issues/18028 for the `$0` failure mode.
// The path token is appended so the entrypoint can verify the rewrite
// originated from this build's route table and not from an external caller.
const getIsrPath = (pathToken: string) =>
	`/_isr?${ASTRO_PATH_PARAM}=$1&${ASTRO_PATH_TOKEN_PARAM}=${pathToken}`;

/**
 * Wraps a route regex source in an outer capture group so the full match is
 * available as `$1` in Vercel's route `dest` substitution. Inner groups shift
 * to `$2`, `$3`, etc., but `dest` only references `$1`.
 *
 * `^\/one\/?$` → `^(\/one\/?)$`
 */
function wrapPatternInCaptureGroup(source: string): string {
	return source.replace(/^\^(.*)\$$/, '^($1)$');
}

// https://vercel.com/docs/concepts/functions/serverless-functions/runtimes/node-js#node.js-version
const SUPPORTED_NODE_VERSIONS: Record<
	string,
	| {
			status: 'default';
	  }
	| {
			status: 'available';
	  }
	| {
			status: 'beta';
	  }
	| {
			status: 'retiring';
			removal: Date | string;
			warnDate: Date;
	  }
	| {
			status: 'deprecated';
	  }
> = {
	18: {
		status: 'deprecated',
	},
	20: {
		status: 'deprecated',
	},
	22: {
		status: 'available',
	},
	24: {
		status: 'available',
	},
	26: {
		status: 'default',
	},
};

function getAdapter({
	middlewareMode,
	skewProtection,
	buildOutput,
	staticHeaders,
}: {
	buildOutput: 'server' | 'static';
	middlewareMode: NonNullable<VercelServerlessConfig['middlewareMode']>;
	skewProtection: boolean;
	staticHeaders: NonNullable<VercelServerlessConfig['staticHeaders']>;
}): AstroAdapter {
	return {
		name: PACKAGE_NAME,
		entrypointResolution: 'auto',
		serverEntrypoint: `${PACKAGE_NAME}/entrypoint`,
		adapterFeatures: {
			buildOutput,
			middlewareMode,
			preserveBuildServerDir: true,
			staticHeaders,
		},
		supportedAstroFeatures: {
			hybridOutput: 'stable',
			staticOutput: 'stable',
			serverOutput: 'stable',
			sharpImageService: 'stable',
			i18nDomains: 'experimental',
			envGetSecret: 'stable',
		},
		client: {
			internalFetchHeaders: skewProtection
				? (): Record<string, string> => {
						const deploymentId = process.env.VERCEL_DEPLOYMENT_ID;
						if (deploymentId) {
							return { 'x-deployment-id': deploymentId };
						}
						return {};
					}
				: undefined,
			assetQueryParams:
				skewProtection && process.env.VERCEL_DEPLOYMENT_ID
					? new URLSearchParams({ dpl: process.env.VERCEL_DEPLOYMENT_ID })
					: undefined,
		},
	};
}

export interface VercelServerlessConfig {
	/** Configuration for [Vercel Web Analytics](https://vercel.com/docs/concepts/analytics). */
	webAnalytics?: VercelWebAnalyticsConfig;

	/** Force files to be bundled with your function. This is helpful when you notice missing files. */
	includeFiles?: string[];

	/** Exclude any files from the bundling process that would otherwise be included. */
	excludeFiles?: string[];

	/** When enabled, an Image Service powered by the Vercel Image Optimization API will be automatically configured and used in production. In development, the image service specified by devImageService will be used instead. */
	imageService?: boolean;

	/** Configuration options for [Vercel’s Image Optimization API](https://vercel.com/docs/concepts/image-optimization). See [Vercel’s image configuration documentation](https://vercel.com/docs/build-output-api/v3/configuration#images) for a complete list of supported parameters. */
	imagesConfig?: VercelImageConfig;

	/** Allows you to configure which image service to use in development when imageService is enabled. */
	devImageService?: DevImageService;

	/**
	 * Controls when and how middleware executes.
	 * - 'classic' (default): Middleware runs for prerendered pages at build time, and for SSR pages at request time.
	 * - 'edge': Middleware is deployed as a separate edge function.
	 */
	middlewareMode?: MiddlewareMode;

	/**
	 * @deprecated Use `middlewareMode: 'edge'` instead.
	 */
	edgeMiddleware?: boolean;

	/** The maximum duration (in seconds) that Serverless Functions can run before timing out. See the [Vercel documentation](https://vercel.com/docs/functions/serverless-functions/runtimes#maxduration) for the default and maximum limit for your account plan. */
	maxDuration?: number;

	/** Whether to cache on-demand rendered pages in the same way as static files. */
	isr?: boolean | VercelISRConfig;
	/**
	 * It enables Vercel skew protection: https://vercel.com/docs/deployments/skew-protection
	 */
	skewProtection?: boolean;

	/**
	 * If enabled, the adapter will save [static headers in the framework API file](https://docs.netlify.com/frameworks-api/#headers).
	 *
	 * Here the list of the headers that are added:
	 * - The CSP header of the static pages is added when CSP support is enabled.
	 */
	staticHeaders?: boolean;
}

interface VercelISRConfig {
	/**
	 * A secret random string that you create.
	 * Its presence in the `__prerender_bypass` cookie will result in fresh responses being served, bypassing the cache. See Vercel’s documentation on [Draft Mode](https://vercel.com/docs/build-output-api/v3/features#draft-mode) for more information.
	 * Its presence in the `x-prerender-revalidate` header will result in a fresh response which will then be cached for all future requests to be used. See Vercel’s documentation on [On-Demand Incremental Static Regeneration (ISR)](https://vercel.com/docs/build-output-api/v3/features#on-demand-incremental-static-regeneration-isr) for more information.
	 *
	 * @default `undefined`
	 */
	bypassToken?: string;

	/**
	 * Expiration time (in seconds) before the pages will be re-generated.
	 * Control expiration time per page by setting `maxAge` via `Astro.cache.set()` or by returning `Cache-Control` response headers.
	 *
	 * Pages are cached for 365 days by default (31_536_000 seconds).
	 *
	 * Set to `false` to keep pages cached as long as the current deployment is in production.
	 * Note that when set to `false` you cannot control page expiration with `Astro.cache.set()` or `Cache-Control` headers.
	 *
	 * @default `31536000`
	 */
	expiration?: number | false;

	/**
	 * When `true`, Vercel serves the response body of the ISR function for every status code, including error status codes. When `false`, Vercel replaces error responses (e.g. a custom `500` page rendered by Astro) with its own error page. See Vercel’s documentation on the [prerender configuration file](https://vercel.com/docs/build-output-api/primitives#prerender-configuration-file) for more information.
	 *
	 * @default `false`
	 */
	exposeErrBody?: boolean;

	/**
	 * Paths that will always be served by a serverless function instead of an ISR function.
	 *
	 * @default `[]`
	 */
	exclude?: (string | RegExp)[];
}

export default function vercelAdapter({
	webAnalytics,
	includeFiles: _includeFiles = [],
	excludeFiles: _excludeFiles = [],
	imageService,
	imagesConfig,
	devImageService = 'sharp',
	middlewareMode,
	edgeMiddleware,
	maxDuration,
	isr = false,
	skewProtection = process.env.VERCEL_SKEW_PROTECTION_ENABLED === '1',
	staticHeaders = false,
}: VercelServerlessConfig = {}): AstroIntegration {
	// Resolve middleware mode with backward compatibility
	const resolvedMiddlewareMode = middlewareMode ?? (edgeMiddleware ? 'edge' : 'classic');

	if (maxDuration) {
		if (typeof maxDuration !== 'number') {
			throw new TypeError(`maxDuration must be a number`, {
				cause: maxDuration,
			});
		}
		if (maxDuration <= 0) {
			throw new TypeError(`maxDuration must be a positive number`, {
				cause: maxDuration,
			});
		}
	}

	let _config: AstroConfig;
	let _buildTempFolder: URL;
	let _serverEntry: string;
	let _middlewareEntryPoint: URL | undefined;
	let _hasServerBuild = false;
	let _routeToHeaders: RouteToHeaders | undefined = undefined;
	// Extra files to be merged with `includeFiles` during build
	const extraFilesToInclude: URL[] = [];
	// Secret used to verify that the caller is the astro-generated edge middleware and not a third-party
	const middlewareSecret = crypto.randomUUID();

	let _buildOutput: 'server' | 'static';

	let staticDir: URL | undefined;
	let routes: IntegrationResolvedRoute[];

	return {
		name: PACKAGE_NAME,
		hooks: {
			'astro:config:setup': async ({ command, config, updateConfig, injectScript, logger }) => {
				if (webAnalytics?.enabled) {
					injectScript(
						'head-inline',
						await getInjectableWebAnalyticsContent({
							mode: command === 'dev' ? 'development' : 'production',
						}),
					);
				}

				staticDir = new URL('./.vercel/output/static', config.root);
				updateConfig({
					build: {
						format: 'directory',
						redirects: false,
						...(config.output === 'static'
							? { server: new URL('./.vercel/output/server/', config.root) }
							: {}),
					},
					integrations: [
						{
							name: 'astro:copy-vercel-output',
							hooks: {
								'astro:build:done': async () => {
									logger.info('Copying static files to .vercel/output/static');
									const _staticDir =
										_buildOutput === 'static' ? _config.outDir : _config.build.client;
									cpSync(_staticDir, new URL('./.vercel/output/static/', _config.root), {
										recursive: true,
									});
								},
							},
						},
					],
					vite: {
						ssr: {
							external: ['@vercel/nft'],
						},
						plugins: [
							createConfigPlugin({
								middlewareSecret,
								skewProtection,
							}),
						],
					},
					...getAstroImageConfig(
						imageService,
						imagesConfig,
						command,
						devImageService,
						config.image,
					),
				});
			},
			'astro:routes:resolved': (params) => {
				routes = params.routes;
			},
			'astro:config:done': ({ setAdapter, config, logger, buildOutput }) => {
				_buildOutput = buildOutput;

				if (_buildOutput === 'server') {
					if (maxDuration && maxDuration > 900) {
						logger.warn(
							`maxDuration is set to ${maxDuration} seconds, which is longer than the maximum allowed duration of 900 seconds.`,
						);
						logger.warn(
							`Please make sure that your plan allows for this duration. See https://vercel.com/docs/functions/serverless-functions/runtimes#maxduration for more information.`,
						);
					}
					const vercelConfigPath = new URL('vercel.json', config.root);
					if (
						config.trailingSlash &&
						config.trailingSlash !== 'ignore' &&
						existsSync(vercelConfigPath)
					) {
						try {
							const vercelConfig = JSON.parse(readFileSync(vercelConfigPath, 'utf-8'));
							if (
								(vercelConfig.trailingSlash === true && config.trailingSlash === 'never') ||
								(vercelConfig.trailingSlash === false && config.trailingSlash === 'always')
							) {
								logger.error(
									`
	Your "vercel.json" \`trailingSlash\` configuration (set to \`${vercelConfig.trailingSlash}\`) will conflict with your Astro \`trailingSlash\` configuration (set to \`${JSON.stringify(config.trailingSlash)}\`).
	This would cause infinite redirects or duplicate content issues. 
	Please remove the \`trailingSlash\` configuration from your \`vercel.json\` file or Astro config.
`,
								);
							}
						} catch (_err) {
							logger.warn(`Your "vercel.json" config is not a valid json file.`);
						}
					}
					setAdapter(
						getAdapter({
							buildOutput: _buildOutput,
							middlewareMode: resolvedMiddlewareMode,
							skewProtection,
							staticHeaders: staticHeaders,
						}),
					);
				} else {
					setAdapter(
						getAdapter({
							middlewareMode: resolvedMiddlewareMode,
							skewProtection,
							buildOutput: _buildOutput,
							staticHeaders: staticHeaders,
						}),
					);
				}
				_config = config;
				_buildTempFolder = config.build.server;
				_serverEntry = config.build.serverEntry;
			},
			'astro:build:start': async () => {
				_hasServerBuild = false;
				// Ensure to have `.vercel/output` empty.
				await emptyDir(new URL('./.vercel/output/', _config.root));
			},
			'astro:build:ssr': async ({ middlewareEntryPoint }) => {
				_hasServerBuild = true;
				_middlewareEntryPoint = middlewareEntryPoint;
			},

			'astro:build:generated': ({ routeToHeaders }) => {
				_routeToHeaders = routeToHeaders;
			},
			'astro:build:done': async ({ logger }: HookParameters<'astro:build:done'>) => {
				const outDir = new URL('./.vercel/output/', _config.root);

				if (staticDir) {
					if (existsSync(staticDir)) {
						await emptyDir(staticDir);
					}
					mkdirSync(new URL('./.vercel/output/static/', _config.root), {
						recursive: true,
					});

					mkdirSync(new URL('./.vercel/output/server/', _config.root), { recursive: true });

					if (_buildOutput !== 'static') {
						cpSync(_config.build.server, new URL('./.vercel/output/_functions/', _config.root), {
							recursive: true,
						});
					}
				}

				const routeDefinitions: Array<{
					src: string;
					dest: string;
					middlewarePath?: string;
				}> = [];

				if (_hasServerBuild) {
					// Merge any includes from `vite.assetsInclude
					if (_buildOutput === 'server' && _config.vite.assetsInclude) {
						const mergeGlobbedIncludes = (globPattern: unknown) => {
							if (typeof globPattern === 'string') {
								const entries = globSync(globPattern).map((p) => pathToFileURL(p));
								extraFilesToInclude.push(...entries);
							} else if (Array.isArray(globPattern)) {
								for (const pattern of globPattern) {
									mergeGlobbedIncludes(pattern);
								}
							}
						};

						mergeGlobbedIncludes(_config.vite.assetsInclude);
					}

					const includeFiles = _includeFiles
						.map((file) => new URL(file, _config.root))
						.concat(extraFilesToInclude);
					const excludeFiles = _excludeFiles.map((file) => new URL(file, _config.root));

					const builder = new VercelBuilder(
						_config,
						excludeFiles,
						includeFiles,
						logger,
						outDir,
						maxDuration,
					);

					const entryFile = new URL(_serverEntry, _buildTempFolder);
					// Routes the edge middleware forwards to `_isr` instead of `_render`.
					const isrRoutes: string[] = [];
					// Checked first: a dynamic ISR route can also match an excluded path.
					const isrExcludedRoutes: string[] = [];
					if (_buildOutput === 'server' && isr) {
						const isrConfig = typeof isr === 'object' ? isr : {};
						await builder.buildServerlessFolder(entryFile, NODE_PATH, _config.root);
						if (isrConfig.exclude?.length) {
							const expandedExclusions = isrConfig.exclude.flatMap((exclusion) => {
								if (exclusion instanceof RegExp) {
									return routes
										.filter((route) => exclusion.test(route.pattern))
										.map((route) => route.pattern);
								}

								return [exclusion];
							});

							const dest = _middlewareEntryPoint ? MIDDLEWARE_PATH : NODE_PATH;
							for (const route of expandedExclusions) {
								// vercel interprets src as a regex pattern, so we need to escape it
								const src = escapeRegex(route);
								routeDefinitions.push({ src, dest });
								isrExcludedRoutes.push(src);
							}
						}
						await builder.buildISRFolder(entryFile, '_isr', isrConfig, _config.root);
						const serverIslandPattern = `${_config.serverIslands.routePrefix}[name]`;
						for (const route of routes) {
							// Do not create _isr route entries for excluded routes
							const excludeRouteFromIsr = isrConfig.exclude?.some((exclusion) => {
								if (exclusion instanceof RegExp) {
									return exclusion.test(route.pattern);
								}

								return exclusion === route.pattern;
							});

							if (!excludeRouteFromIsr) {
								let src = route.patternRegex.source;
								const isInternal =
									src.startsWith('^\\/_image') ||
									(route.origin === 'internal' && route.pattern === serverIslandPattern);

								let dest = getIsrPath(middlewareSecret);
								if (isInternal) {
									dest = NODE_PATH;
								} else if (_middlewareEntryPoint) {
									// The middleware has to run before the cache is consulted.
									dest = MIDDLEWARE_PATH;
								} else {
									// `dest` references `$1`, so wrap `src` to make the full
									// match the first capture group.
									src = wrapPatternInCaptureGroup(src);
								}

								if (!route.isPrerendered) {
									routeDefinitions.push({ src, dest });
									if (!isInternal) isrRoutes.push(src);
								}
							}
						}
					} else {
						await builder.buildServerlessFolder(entryFile, NODE_PATH, _config.root);
						const dest = _middlewareEntryPoint ? MIDDLEWARE_PATH : NODE_PATH;
						for (const route of routes) {
							if (!route.isPrerendered)
								routeDefinitions.push({
									src: route.patternRegex.source,
									dest,
								});
						}
					}

					if (_middlewareEntryPoint) {
						await builder.buildMiddlewareFolder(
							_middlewareEntryPoint,
							MIDDLEWARE_PATH,
							middlewareSecret,
							{ isrRoutes, isrExcludedRoutes },
						);
					}
				}
				const fourOhFourRoute = routes.find((route) => route.pathname === '/404');
				const vercelConfigJson = new URL('./.vercel/output/config.json', _config.root);
				const finalRoutes: Route[] = [];
				if (_hasServerBuild) {
					finalRoutes.push(...routeDefinitions);
				}

				if (fourOhFourRoute) {
					if (_buildOutput === 'server') {
						// When the 404 page is prerendered, serve /404.html with a
						// forced 404 status.  When it is server-rendered, forward to
						// the function without forcing a status so middleware rewrites
						// to valid routes can return 200.  Genuinely unmatched paths
						// still get 404 from the server-rendered 404.astro page.
						finalRoutes.push({
							src: '/.*',
							dest: fourOhFourRoute.isPrerendered
								? '/404.html'
								: _middlewareEntryPoint
									? MIDDLEWARE_PATH
									: NODE_PATH,
							...(fourOhFourRoute.isPrerendered && { status: 404 }),
						});
					} else {
						finalRoutes.push({
							src: '/.*',
							dest: '/404.html',
							status: 404,
						});
					}
				}
				// The Vercel `trailingSlash` option
				let trailingSlash: boolean | undefined;
				// Vercel's `trailingSlash` option maps to Astro's like so:
				// - `true` -> `"always"`
				// - `false` -> `"never"`
				// - `undefined` -> `"ignore"`
				// If config is set to "ignore", we leave it as undefined.
				if (_config.trailingSlash && _config.trailingSlash !== 'ignore') {
					// Otherwise, map it accordingly.
					trailingSlash = _config.trailingSlash === 'always';
				}

				// `headers` are emitted before the `filesystem` handle, which hashed assets always hit.
				const { routes: transformedRoutes, error } = getTransformedRoutes({
					trailingSlash,
					rewrites: [],
					redirects: getRedirects(routes, _config),
					headers: [
						{
							source: `/${_config.build.assets}/(.*)`,
							headers: [{ key: 'cache-control', value: 'public, max-age=31536000, immutable' }],
						},
					],
				});
				if (error) {
					throw new AstroError(
						`Error generating redirects: ${error.message}`,
						error.link ? `${error.action ?? 'More info'}: ${error.link}` : undefined,
					);
				}

				let images: VercelImageConfig | undefined;
				if (imagesConfig) {
					images = {
						...imagesConfig,
						domains:
							imagesConfig.domains || _config.image.domains
								? [...(imagesConfig.domains ?? []), ...(_config.image.domains ?? [])]
								: undefined,
						remotePatterns: [...(imagesConfig.remotePatterns ?? [])],
					};
					const remotePatterns = _config.image.remotePatterns;
					for (const pattern of remotePatterns) {
						if (isAcceptedPattern(pattern)) {
							images.remotePatterns?.push(pattern);
						}
					}
				} else if (imageService) {
					images = getDefaultImageConfig(_config.image);
				}

				const normalized = normalizeRoutes([...(transformedRoutes ?? []), ...finalRoutes]);
				if (normalized.error) {
					throw new AstroError(
						`Error generating routes: ${normalized.error.message}`,
						normalized.error.link
							? `${normalized.error.action ?? 'More info'}: ${normalized.error.link}`
							: undefined,
					);
				}

				if (_routeToHeaders && _routeToHeaders.size > 0) {
					if (!normalized.routes) {
						normalized.routes = [];
					}
					if (staticHeaders) {
						const routesWithConfigHeaders = createRoutesWithStaticHeaders(_routeToHeaders, _config);
						const fileSystemRouteIndex = normalized.routes.findIndex(
							(r) => 'handle' in r && r.handle === 'filesystem',
						);
						normalized.routes.splice(fileSystemRouteIndex, 0, ...routesWithConfigHeaders);
					}
				}

				// Output configuration
				// https://vercel.com/docs/build-output-api/v3#build-output-configuration
				await writeJson(vercelConfigJson, {
					version: 3,
					routes: normalized.routes,
					images,
				});

				// Remove temporary folder
				if (_hasServerBuild) {
					await removeDir(_buildTempFolder);
				}
			},
		},
	};
}

function isAcceptedPattern(pattern: any): pattern is RemotePattern {
	if (pattern == null) {
		return false;
	}
	if (!pattern.hostname) {
		return false;
	}
	if (pattern.protocol && (pattern.protocol !== 'http' || pattern.protocol !== 'https')) {
		return false;
	}
	return true;
}

type Runtime = `nodejs${string}.x` | `bun${string}.x`;

class VercelBuilder {
	readonly NTF_CACHE = {};
	readonly config: AstroConfig;
	readonly excludeFiles: URL[];
	readonly includeFiles: URL[];
	readonly logger: AstroIntegrationLogger;
	readonly outDir: URL;
	readonly maxDuration: number | undefined;
	readonly runtime: string;

	constructor(
		config: AstroConfig,
		excludeFiles: URL[],
		includeFiles: URL[],
		logger: AstroIntegrationLogger,
		outDir: URL,
		maxDuration?: number,
		runtime = getRuntime(process, logger),
	) {
		this.config = config;
		this.excludeFiles = excludeFiles;
		this.includeFiles = includeFiles;
		this.logger = logger;
		this.outDir = outDir;
		this.maxDuration = maxDuration;
		this.runtime = runtime;
	}

	async buildServerlessFolder(entry: URL, functionName: string, root: URL) {
		const { includeFiles, excludeFiles, logger, NTF_CACHE, runtime, maxDuration } = this;
		// .vercel/output/functions/<name>.func/
		const functionFolder = new URL(`./functions/${functionName}.func/`, this.outDir);
		const packageJson = new URL(`./functions/${functionName}.func/package.json`, this.outDir);
		const vcConfig = new URL(`./functions/${functionName}.func/.vc-config.json`, this.outDir);

		// Copy necessary files (e.g. node_modules/)
		const { handler } = await copyDependenciesToFunction(
			{
				entry,
				outDir: functionFolder,
				includeFiles,
				excludeFiles,
				logger,
				root,
			},
			NTF_CACHE,
		);

		// Enable ESM
		// https://aws.amazon.com/blogs/compute/using-node-js-es-modules-and-top-level-await-in-aws-lambda/
		await writeJson(packageJson, {
			type: 'module',
		});

		// Serverless function config
		// https://vercel.com/docs/build-output-api/v3#vercel-primitives/serverless-functions/configuration
		await writeJson(vcConfig, {
			runtime,
			handler: handler.replaceAll('\\', '/'),
			launcherType: 'Nodejs',
			maxDuration,
			supportsResponseStreaming: true,
		});
	}

	async buildISRFolder(entry: URL, functionName: string, isr: VercelISRConfig, root: URL) {
		await this.buildServerlessFolder(entry, functionName, root);
		const prerenderConfig = new URL(
			`./functions/${functionName}.prerender-config.json`,
			this.outDir,
		);
		// https://vercel.com/docs/build-output-api/v3/primitives#prerender-configuration-file
		await writeJson(prerenderConfig, {
			expiration: isr.expiration ?? 365 * 24 * 60 * 60,
			bypassToken: isr.bypassToken,
			allowQuery: [ASTRO_PATH_PARAM, ASTRO_PATH_TOKEN_PARAM],
			passQuery: true,
			exposeErrBody: isr.exposeErrBody,
		});
	}

	async buildMiddlewareFolder(
		entry: URL,
		functionName: string,
		middlewareSecret: string,
		isrForwarding?: IsrForwarding,
	) {
		const functionFolder = new URL(`./functions/${functionName}.func/`, this.outDir);

		await generateEdgeMiddleware(
			entry,
			this.config.root,
			new URL(VERCEL_EDGE_MIDDLEWARE_FILE, this.config.srcDir),
			new URL('./middleware.mjs', functionFolder),
			middlewareSecret,
			this.logger,
			isrForwarding,
		);

		await writeJson(new URL(`./.vc-config.json`, functionFolder), {
			runtime: 'edge',
			entrypoint: 'middleware.mjs',
		});
	}
}

export function getRuntime(process: NodeJS.Process, logger: AstroIntegrationLogger): Runtime {
	if (process.versions.bun) {
		const major = process.versions.bun.split('.')[0]; // '1.3.9' --> '1'
		return `bun${major}.x`;
	}
	const version = process.version.slice(1); // 'v18.19.0' --> '18.19.0'
	const major = version.split('.')[0]; // '18.19.0' --> '18'
	const support = SUPPORTED_NODE_VERSIONS[major];
	if (support === undefined) {
		logger.warn(
			`\n` +
				`\tThe local Node.js version (${major}) is not supported by Vercel Serverless Functions.\n` +
				`\tYour project will use Node.js 26 as the runtime instead.\n` +
				`\tConsider switching your local version to 26.\n`,
		);
		return 'nodejs26.x';
	}
	if (support.status === 'default' || support.status === 'available') {
		return `nodejs${major}.x`;
	}
	if (support.status === 'retiring') {
		if (support.warnDate && new Date() >= support.warnDate) {
			logger.warn(
				`Your project is being built for Node.js ${major} as the runtime, which is retiring by ${support.removal}.`,
			);
		}
		return `nodejs${major}.x`;
	}
	if (support.status === 'beta') {
		logger.warn(
			`Your project is being built for Node.js ${major} as the runtime, which is currently in beta for Vercel Serverless Functions.`,
		);
		return `nodejs${major}.x`;
	}
	if (support.status === 'deprecated') {
		logger.warn(
			`\n` +
				`\tYour project is being built for Node.js ${major} as the runtime.\n` +
				`\tThis version is deprecated by Vercel Serverless Functions.\n` +
				`\tConsider upgrading your local version to 26.\n`,
		);
		return `nodejs${major}.x`;
	}
	return 'nodejs26.x';
}

function createRoutesWithStaticHeaders(
	staticHeaders: RouteToHeaders,
	config: AstroConfig,
): RouteWithSrc[] {
	const vercelHeaders: RouteWithSrc[] = [];
	for (const [pathname, { headers }] of staticHeaders.entries()) {
		if (config.security.csp) {
			const csp = headers.get('Content-Security-Policy');

			if (csp) {
				const _headers = {
					'content-security-policy': csp,
				};
				vercelHeaders.push({
					src: pathname,
					headers: _headers,
				});
			}
		}
	}

	return vercelHeaders;
}
