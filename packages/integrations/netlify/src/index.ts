import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { emptyDir } from '@astrojs/internal-helpers/fs';
import { createRedirectsFromAstroRoutes, printAsRedirects } from '@astrojs/underscore-redirects';
import type { Config as FunctionConfig } from '@netlify/functions';
import type { FunctionContext, ServerContext } from '@netlify/types';
import netlifyVitePlugin, { type NetlifyPluginOptions } from '@netlify/vite-plugin';
import type {
	AstroConfig,
	AstroIntegration,
	AstroIntegrationLogger,
	HookParameters,
	IntegrationResolvedRoute,
	MiddlewareMode,
	RouteToHeaders,
} from 'astro';
import { rolldown } from 'rolldown';
import { glob, globSync } from 'tinyglobby';
import { copyDependenciesToFunction } from './lib/nft.js';
import { sessionDrivers } from 'astro/config';
import { createConfigPlugin } from './vite-plugin-config.js';

const { version: packageVersion } = JSON.parse(
	await readFile(new URL('../package.json', import.meta.url), 'utf8'),
);

export interface NetlifyLocals {
	netlify: {
		context: FunctionContext | ServerContext;
	};
}

type RemotePattern = AstroConfig['image']['remotePatterns'][number];

/**
 * Escape regex metacharacters in a literal string so it matches verbatim.
 */
function escapeRegex(literal: string): string {
	return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Convert a remote pattern object to a regex string
 */
export function remotePatternToRegex(
	pattern: RemotePattern,
	logger: AstroIntegrationLogger,
): string | undefined {
	let { protocol, hostname, port, pathname } = pattern;

	let regexStr = '^';

	if (protocol) {
		regexStr += `${protocol}://`;
	} else {
		// Default to matching any protocol
		regexStr += '[a-z]+://';
	}

	if (hostname) {
		if (hostname.startsWith('**.')) {
			// match one or more subdomains
			regexStr += '([a-z0-9-]+\\.)+';
			hostname = hostname.substring(3);
		} else if (hostname.startsWith('*.')) {
			// match exactly one subdomain
			regexStr += '([a-z0-9-]+\\.)';
			hostname = hostname.substring(2); // Remove '*.' from the beginning
		}
		// Escape metacharacters in the literal hostname so they match verbatim.
		regexStr += escapeRegex(hostname);
	} else {
		regexStr += '[a-z0-9.-]+';
	}

	if (port) {
		regexStr += `:${port}`;
	} else {
		// Default to matching any port
		regexStr += '(:[0-9]+)?';
	}

	if (pathname) {
		if (pathname.endsWith('/**')) {
			// Match any path below the prefix directory, keeping the `/` separator so
			// sibling paths that share the prefix (e.g. `/public-assets` for `/public/**`)
			// don't match. Escape the literal prefix so metacharacters (e.g. `.`) match
			// verbatim instead of acting as wildcards.
			regexStr += `(${escapeRegex(pathname.slice(0, -3))}\/[^?#]+)`;
		} else if (pathname.endsWith('/*')) {
			// Match one level of path
			regexStr += `(${escapeRegex(pathname.replace('/*', ''))}\/[^/?#]+)\/?`;
		} else {
			// Exact match
			regexStr += `(${escapeRegex(pathname)})`;
		}
	} else {
		// Default to matching any path
		regexStr += '(\\/[^?#]*)?';
	}
	if (!regexStr.endsWith('.*)')) {
		// Match query, but only if it's not already matched by the pathname
		regexStr += '([?][^#]*)?';
	}
	// Anchor to end of string so .test() can't match a prefix
	regexStr += '$';
	try {
		// nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp
		// This only validates the generated pattern before handing it to Netlify.
		new RegExp(regexStr);
	} catch {
		logger.warn(
			`Could not generate a valid regex from the remotePattern "${JSON.stringify(
				pattern,
			)}". Please check the syntax.`,
		);
		return undefined;
	}
	return regexStr;
}

function remoteImagesFromAstroConfig(
	config: AstroConfig,
	logger: AstroIntegrationLogger,
): string[] {
	const remoteImages: string[] = [];
	// Domains get a simple regex match
	remoteImages.push(
		...config.image.domains.map((domain) => `^https?:\/\/${escapeRegex(domain)}\/.*$`),
	);
	// Remote patterns need to be converted to regexes
	remoteImages.push(
		...config.image.remotePatterns
			.map((pattern) => remotePatternToRegex(pattern, logger))
			.filter(Boolean as unknown as (pattern?: string) => pattern is string),
	);
	return remoteImages;
}

async function writeNetlifyFrameworkConfig(
	config: AstroConfig,
	staticHeaders: RouteToHeaders | undefined,
	logger: AstroIntegrationLogger,
	hasServer: boolean,
) {
	const remoteImages = remoteImagesFromAstroConfig(config, logger);

	const headers = [];
	if (!config.build.assetsPrefix) {
		headers.push({
			for: `${config.base}${config.base.endsWith('/') ? '' : '/'}${config.build.assets}/*`,
			values: {
				'Cache-Control': 'public, max-age=31536000, immutable',
			},
		});
	}

	if (staticHeaders && staticHeaders.size > 0) {
		for (const [pathname, { headers: routeHeaders }] of staticHeaders.entries()) {
			if (config.security.csp) {
				const csp = routeHeaders.get('Content-Security-Policy');

				if (csp) {
					headers.push({
						for: pathname,
						values: {
							'Content-Security-Policy': csp,
						},
					});
				}
			}
		}
	}

	// See https://docs.netlify.com/image-cdn/create-integration/
	const deployConfigDir = new URL('.netlify/v1/', config.root);
	await mkdir(deployConfigDir, { recursive: true });
	await writeFile(
		new URL('./config.json', deployConfigDir),
		JSON.stringify({
			images: { remote_images: remoteImages },
			headers,
			// Set here rather than in the server entry's config, because Netlify Build
			// versions before 37.10.0 fail on an unknown key there but ignore one here.
			...(hasServer && { server: { generator: `@astrojs/netlify@${packageVersion}` } }),
		}),
	);
}

async function writeSkewProtectionConfig(config: AstroConfig) {
	const deployId = process.env.DEPLOY_ID;
	if (!deployId) {
		return; // Skip if not deploying to Netlify
	}

	const serverIslandPrefix = `${config.base.replace(/\/$/, '')}${config.serverIslands.routePrefix}`;
	const patterns = ['/_actions/.*', `${escapeRegex(serverIslandPrefix)}.*`, '.*\\.(html)$'];
	if (!config.build.assetsPrefix) {
		patterns.push(`/${config.build.assets}/.*`);
	}

	const deployConfigDir = new URL('.netlify/v1/', config.root);
	await mkdir(deployConfigDir, { recursive: true });
	await writeFile(
		new URL('./skew-protection.json', deployConfigDir),
		JSON.stringify({
			patterns,
			sources: [
				{ type: 'header', name: 'X-Netlify-Deploy-ID' },
				{ type: 'query', name: 'dpl' },
			],
		}),
	);
}

export interface NetlifyIntegrationConfig {
	/**
	 * Force files to be bundled with your SSR function.
	 * This is useful for including any type of file that is not directly detected by the bundler,
	 * like configuration files or assets that are dynamically imported at runtime.
	 *
	 * Note: File paths are resolved relative to your project's `root`. Absolute paths may not work as expected.
	 *
	 * @example
	 * ```js
	 * includeFiles: ['./src/data/*.json', './src/locales/*.yml', './src/config/*.yaml']
	 * ```
	 */
	includeFiles?: string[];

	/**
	 * Exclude files from the bundling process.
	 * This is useful for excluding any type of file that is not intended to be bundled with your SSR function,
	 * such as large assets, temporary files, or sensitive local configuration files.
	 *
	 * @example
	 * ```js
	 * excludeFiles: ['./src/secret/*.json', './src/temp/*.txt']
	 * ```
	 */
	excludeFiles?: string[];

	/**
	 * If enabled, On-Demand-Rendered pages are cached for up to a year.
	 * This is useful for pages that are not updated often, like a blog post,
	 * but that you have too many of to pre-render at build time.
	 *
	 * You can override this behavior on a per-page basis
	 * by setting the `Cache-Control`, `CDN-Cache-Control` or `Netlify-CDN-Cache-Control` header
	 * from within the Page:
	 *
	 * ```astro
	 * // src/pages/cached-clock.astro
	 * Astro.response.headers.set('CDN-Cache-Control', "public, max-age=45, must-revalidate");
	 * ---
	 * <p>{Date.now()}</p>
	 * ```
	 */
	cacheOnDemandPages?: boolean;

	/**
	 * Controls when and how middleware executes.
	 * - 'classic' (default): Middleware runs for prerendered pages at build time, and for SSR pages at request time.
	 * - 'edge': Middleware is deployed as a separate edge function. Recommended if you want to implement authentication, redirects, or similar things.
	 * - `{ type: 'edge', ...settings }`: Middleware is deployed as an edge function, with [its settings](https://docs.netlify.com/build/edge-functions/declarations/).
	 */
	middlewareMode?: MiddlewareMode | NetlifyEdgeMiddlewareOptions;

	/**
	 * @deprecated Use `middlewareMode: 'edge'` instead.
	 *
	 * If enabled, Astro Middleware is deployed as an Edge Function and applies to all routes.
	 * Caveat: Locals set in Middleware are not applied to prerendered pages, because they've been rendered at build-time and are served from the CDN.
	 *
	 * @default {false}
	 */
	edgeMiddleware?: boolean;

	/**
	 * If enabled, Netlify Image CDN is used for image optimization.
	 * This transforms images on-the-fly without impacting build times.
	 *
	 * If disabled, Astro's built-in image optimization is run at build-time instead.
	 *
	 * @default {true}
	 */
	imageCDN?: boolean;

	/**
	 * If enabled, the adapter will save [static headers in the framework API file](https://docs.netlify.com/frameworks-api/#headers).
	 *
	 * Here the list of the headers that are added:
	 * - The CSP header of the static pages is added when CSP support is enabled.
	 */
	staticHeaders?: boolean;

	/**
	 * Netlify features to enable when running `astro dev`. These work best when your site is linked to a Netlify site using `netlify link`.
	 *
	 * Either a boolean to enable or disable all features, or an object to enable specific features.
	 *
	 * - `images`: Enables the Netlify Image CDN in local development. Default: true
	 * - `environmentVariables`: If your site is linked to a Netlify site, this will automatically load the environment variables from the Netlify site or team. Default: false
	 * - `edgeFunctions`: Enables emulation of Netlify Edge Functions defined in your project's `netlify/edge-functions` directory. Some npm packages that access the filesystem may not work in the edge function sandbox. If you encounter errors, disable this and use `netlify dev` instead. Default: true
	 *
	 * @default {{ environmentVariables: false, images: true, edgeFunctions: true }}
	 */
	devFeatures?:
		| { environmentVariables: boolean; images: boolean; edgeFunctions: boolean }
		| boolean;

	/**
	 * Where on-demand rendered pages run.
	 *
	 * - `'functions'` (default): a Netlify Function.
	 * - `{ type: 'functions', ...settings }`: a Netlify Function, with [its settings](https://docs.netlify.com/build/functions/get-started/).
	 * - `'server'`: [Netlify Server](https://docs.netlify.com/build/server/), a long-lived Node.js process,
	 *   so module-level state, such as connection pools and caches, is kept between requests.
	 *   The server is emitted through the Frameworks API, so the project must not have its own
	 *   server entry file in `netlify/server/`, or Netlify fails the build.
	 * - `{ type: 'server', ...settings }`: Netlify Server, with [its settings](https://docs.netlify.com/build/server/configuration/).
	 *   Each setting given here takes precedence over the same setting in the `[server]` section of `netlify.toml`.
	 *
	 * Has no effect on fully static sites.
	 *
	 * @default {'functions'}
	 */
	onDemandRendering?: 'functions' | 'server' | NetlifyFunctionOptions | NetlifyServerOptions;
}

// Keeps exclusive settings, such as `memory` and `vcpu`, exclusive.
type DistributivePick<T, K extends PropertyKey> = T extends unknown
	? Pick<T, Extract<keyof T, K>>
	: never;

export type NetlifyFunctionOptions = { type: 'functions' } & DistributivePick<
	FunctionConfig,
	'excludedPath' | 'memory' | 'rateLimit' | 'region' | 'vcpu'
>;

export interface NetlifyEdgeMiddlewareOptions {
	type: 'edge';
	/** URL paths the middleware doesn't run on, besides the ones the adapter always excludes. */
	excludedPath?: `/${string}` | `/${string}`[];
	/** What happens when the middleware throws: `'fail'` (default), `'bypass'`, or a path to rewrite to. */
	onError?: 'fail' | 'bypass' | `/${string}`;
	rateLimit?: FunctionConfig['rateLimit'];
}

export interface NetlifyServerOptions {
	type: 'server';
	/** URL paths the server doesn't handle, using the same syntax as function paths. */
	excludedPath?: string | string[];
	/** Airport code of the region the server runs in. Netlify defaults to `'cmh'`. */
	region?: 'cmh' | 'fra';
	/** How many instances the server runs. Netlify defaults to `min: 0` and the plan's highest `max`. */
	scale?: { min?: number; max?: number };
	/** Size of the instances the server runs on. Netlify defaults to `'small'`. */
	size?: 'small' | 'medium' | 'large';
}

export default function netlifyIntegration(
	integrationConfig?: NetlifyIntegrationConfig,
): AstroIntegration {
	const onDemandRendering = integrationConfig?.onDemandRendering;
	const serverOptions: NetlifyServerOptions | undefined =
		onDemandRendering === 'server'
			? { type: 'server' }
			: typeof onDemandRendering === 'object' && onDemandRendering.type === 'server'
				? onDemandRendering
				: undefined;
	const useNetlifyServer = serverOptions !== undefined;
	const functionOptions: NetlifyFunctionOptions =
		typeof onDemandRendering === 'object' && onDemandRendering.type === 'functions'
			? onDemandRendering
			: { type: 'functions' };
	const { type: _functionType, ...functionSettings } = functionOptions;
	const middlewareOptions = integrationConfig?.middlewareMode;
	const middlewareMode: MiddlewareMode =
		typeof middlewareOptions === 'object'
			? middlewareOptions.type
			: (middlewareOptions ?? (integrationConfig?.edgeMiddleware ? 'edge' : 'classic'));
	const edgeMiddlewareOptions: NetlifyEdgeMiddlewareOptions =
		typeof middlewareOptions === 'object' ? middlewareOptions : { type: 'edge' };
	const { type: _middlewareType, ...middlewareSettings } = edgeMiddlewareOptions;
	const isRunningInNetlify = Boolean(
		process.env.NETLIFY || process.env.NETLIFY_LOCAL || process.env.NETLIFY_DEV,
	);

	let _config: AstroConfig;
	let outDir: URL;
	let rootDir: URL;
	let astroMiddlewareEntryPoint: URL | undefined = undefined;
	let staticHeadersMap: RouteToHeaders | undefined = undefined;
	// Extra files to be merged with `includeFiles` during build
	const extraFilesToInclude: URL[] = [];
	// Secret used to verify that the caller is the astro-generated edge middleware and not a third-party
	const middlewareSecret = randomUUID();

	let finalBuildOutput: HookParameters<'astro:config:done'>['buildOutput'];

	const TRACE_CACHE = {};

	const ssrBuildDir = () => new URL('./.netlify/build/', rootDir);
	const ssrOutputDir = () => new URL('./.netlify/v1/functions/ssr/', rootDir);
	// Netlify Build looks for the server entry file at the root of this directory, so the
	// traced code goes in a subdirectory where its files can't be mistaken for an entry.
	const serverEntryDir = () => new URL('./.netlify/v2/server/', rootDir);
	const serverOutputDir = () => new URL('./astro/', serverEntryDir());
	const middlewareOutputDir = () => new URL('.netlify/v1/edge-functions/middleware/', rootDir);

	const cleanFunctions = async () =>
		await Promise.all([
			emptyDir(middlewareOutputDir()),
			emptyDir(ssrOutputDir()),
			emptyDir(serverEntryDir()),
			emptyDir(ssrBuildDir()),
		]);

	async function writeRedirects(
		routes: IntegrationResolvedRoute[],
		dir: URL,
		buildOutput: HookParameters<'astro:config:done'>['buildOutput'],
		assets: HookParameters<'astro:build:done'>['assets'],
	) {
		// all other routes are handled by SSR
		const staticRedirects = routes.filter(
			(route) => route.type === 'redirect' && (route.redirect || route.redirectRoute),
		);

		// this is needed to support redirects to dynamic routes
		// on static. not sure why this is needed, but it works.
		for (const { pattern, redirectRoute } of staticRedirects) {
			const distURL = assets.get(pattern);
			if (!distURL && redirectRoute) {
				const redirectDistURL = assets.get(redirectRoute.pattern);
				if (redirectDistURL) {
					assets.set(pattern, redirectDistURL);
				}
			}
		}

		const fallback = finalBuildOutput === 'static' ? '/.netlify/static' : '/.netlify/functions/ssr';
		const redirects = createRedirectsFromAstroRoutes({
			config: _config,
			dir,
			routeToDynamicTargetMap: new Map(staticRedirects.map((route) => [route, fallback])),
			buildOutput,
			assets,
		});
		if (finalBuildOutput !== 'static') {
			// The SSR function (`path: '/*'` with `preferStatic`) and Netlify Server both receive
			// every request that no static file matches, so rewrites to on-demand rendering are
			// redundant. Astro renders those routes, including their redirects, itself.
			redirects.definitions = redirects.definitions.filter(
				(definition) => definition.target !== fallback,
			);
		}

		if (!redirects.empty()) {
			await appendFile(new URL('_redirects', outDir), `\n${printAsRedirects(redirects)}\n`);
		}
	}

	async function getFilesByGlob(
		include: Array<string> = [],
		exclude: Array<string> = [],
	): Promise<Array<URL>> {
		const files = await glob(include, {
			cwd: fileURLToPath(rootDir),
			absolute: true,
			ignore: exclude,
			expandDirectories: false,
		});
		return files.map((file) => pathToFileURL(file));
	}

	async function writeSSRFunction({
		logger,
		root,
		serverEntry,
		notFoundContent,
	}: {
		logger: AstroIntegrationLogger;
		root: URL;
		serverEntry: string;
		notFoundContent: string | undefined;
	}) {
		const entry = new URL(`./${serverEntry}`, ssrBuildDir());

		const _includeFiles = integrationConfig?.includeFiles || [];
		const _excludeFiles = integrationConfig?.excludeFiles || [];

		if (finalBuildOutput === 'server') {
			// Merge any includes from `vite.assetsInclude
			if (_config.vite.assetsInclude) {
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
		}

		const includeFiles = (await getFilesByGlob(_includeFiles, _excludeFiles)).concat(
			extraFilesToInclude,
		);
		const excludeFiles = await getFilesByGlob(_excludeFiles);

		const { handler } = await copyDependenciesToFunction(
			{
				entry,
				outDir: useNetlifyServer ? serverOutputDir() : ssrOutputDir(),
				includeFiles: includeFiles,
				excludeFiles: excludeFiles,
				logger,
				root,
			},
			TRACE_CACHE,
		);

		if (serverOptions) {
			const { type: _type, ...serverSettings } = serverOptions;
			await writeFile(
				new URL('./server.mjs', serverOutputDir()),
				`import { createHandler } from './${handler}';\n\nexport default createHandler(${JSON.stringify({ notFoundContent })});\n`,
			);
			// Netlify bundles the server entry together with everything it imports statically,
			// which moves that code and breaks lookups relative to its own module. Importing the
			// traced output by URL keeps it where it was traced.
			await writeFile(
				new URL('./index.mjs', serverEntryDir()),
				`const { default: handler } = await import(new URL('./astro/server.mjs', import.meta.url).href);

export default handler;

export const config = ${JSON.stringify({ ...serverSettings, includedFiles: ['astro/**'] }, null, '\t')};
`,
			);
			return;
		}

		await writeFile(
			new URL('./ssr.mjs', ssrOutputDir()),
			`
			import { createHandler } from './${handler}';

			export default createHandler(${JSON.stringify({ notFoundContent })});

			// The config must be inlined here instead of imported because Netlify
			// parses this file statically to read the config.
			export const config = ${JSON.stringify({
				...functionSettings,
				includedFiles: ['**/*'],
				name: 'Astro SSR',
				nodeBundler: 'none',
				generator: `@astrojs/netlify@${packageVersion}`,
				path: '/*',
				preferStatic: true,
			})};
		`,
		);
	}

	async function writeMiddleware({
		entrypoint,
		serverEntry,
	}: {
		entrypoint: URL;
		serverEntry: string;
	}) {
		await mkdir(middlewareOutputDir(), { recursive: true });
		await writeFile(
			new URL(`./${serverEntry}`, middlewareOutputDir()),
			/* ts */ `
			import { onRequest } from "${fileURLToPath(entrypoint).replaceAll('\\', '/')}";
			import { createContext, trySerializeLocals } from 'astro/middleware';

			export default async (request, context) => {
				const ctx = createContext({
					request,
					params: {},
					locals: { netlify: { context } },
					clientAddress: context.ip,
				});
				// https://docs.netlify.com/edge-functions/api/#return-a-rewrite
				ctx.rewrite = (target) => {
					if(target instanceof Request) {
						// We can only mutate headers, so if anything else is different, we need to fetch
						// the target URL instead.
						if(target.method !== request.method || target.body || target.url.origin !== request.url.origin) {
							return fetch(target);
						}
						// We can't replace the headers object, so we need to delete all headers and set them again
						request.headers.forEach((_value, key) => {
							request.headers.delete(key);
						});
						target.headers.forEach((value, key) => {
							request.headers.set(key, value);
						});
						return new URL(target.url);
					}
					return new URL(target, request.url);
				};
				const next = () => {
					const { netlify, ...otherLocals } = ctx.locals;
					request.headers.set("x-astro-locals", trySerializeLocals(otherLocals));
					request.headers.set("x-astro-middleware-secret", "${middlewareSecret}");
					return context.next();
				};

				return onRequest(ctx, next);
			}

			export const config = ${JSON.stringify({
				...middlewareSettings,
				name: 'Astro Middleware',
				generator: `@astrojs/netlify@${packageVersion}`,
				path: '/*',
				excludedPath: [
					'/_astro/*',
					'/.netlify/images/*',
					...[middlewareSettings.excludedPath ?? []].flat(),
				],
			})};
			`,
		);

		// taking over bundling, because Netlify bundling trips over NPM modules
		const bundle = await rolldown({
			input: fileURLToPath(new URL(`./${serverEntry}`, middlewareOutputDir())),
			platform: 'neutral',
			resolve: {
				mainFields: ['module', 'main'],
			},
			transform: {
				target: 'es2022',
			},
			external: ['sharp'],
			plugins: [
				{
					name: 'allowNodePrefixedImports',
					resolveId(source) {
						// allow `node:` prefixed imports, which are valid in netlify's deno edge runtime
						if (source.startsWith('node:')) {
							return { id: source, external: true };
						}
					},
				},
			],
		});

		try {
			await bundle.write({
				file: fileURLToPath(new URL('./middleware.mjs', middlewareOutputDir())),
				format: 'esm',
				minify: false,
				banner: 'import process from "node:process";',
			});
		} finally {
			await bundle.close();
		}
	}

	function getLocalDevNetlifyContext(req: IncomingMessage): FunctionContext {
		const isHttps = req.headers['x-forwarded-proto'] === 'https';
		const parseBase64JSON = <T = unknown>(header: string): T | undefined => {
			if (typeof req.headers[header] === 'string') {
				try {
					return JSON.parse(Buffer.from(req.headers[header] as string, 'base64').toString('utf8'));
				} catch {}
			}
		};

		const context: FunctionContext = {
			get url(): never {
				throw new Error('Please use Astro.url instead.');
			},
			// The dev server is a long running process, so promises will run even with a noop
			waitUntil: () => {},
			account: parseBase64JSON('x-nf-account-info') ?? {
				id: 'mock-netlify-account-id',
			},
			deploy: {
				context: 'dev',
				id:
					typeof req.headers['x-nf-deploy-id'] === 'string'
						? req.headers['x-nf-deploy-id']
						: 'mock-netlify-deploy-id',
				published: false,
			},
			site: parseBase64JSON('x-nf-site-info') ?? {
				id: 'mock-netlify-site-id',
				name: 'mock-netlify-site.netlify.app',
				url: `${isHttps ? 'https' : 'http'}://localhost:${isRunningInNetlify ? 8888 : 4321}`,
			},
			geo: parseBase64JSON('x-nf-geo') ?? {
				city: 'Mock City',
				country: { code: 'mock', name: 'Mock Country' },
				subdivision: { code: 'SD', name: 'Mock Subdivision' },
				timezone: 'UTC',
				longitude: 0,
				latitude: 0,
			},
			ip:
				typeof req.headers['x-nf-client-connection-ip'] === 'string'
					? req.headers['x-nf-client-connection-ip']
					: (req.socket.remoteAddress ?? '127.0.0.1'),
			server: {
				region: 'local-dev',
			},
			requestId:
				typeof req.headers['x-nf-request-id'] === 'string'
					? req.headers['x-nf-request-id']
					: 'mock-netlify-request-id',
			get cookies(): never {
				throw new Error('Please use Astro.cookies instead.');
			},
			json: (input) => Response.json(input),
			log: console.info,
			get params(): never {
				throw new Error("context.params don't contain any usable content in Astro.");
			},
			rewrite() {
				throw new Error('context.rewrite is not available in Astro.');
			},
		};

		return context;
	}

	let routes: IntegrationResolvedRoute[];

	return {
		name: '@astrojs/netlify',
		hooks: {
			'astro:config:setup': async ({ config, updateConfig, logger, command }) => {
				rootDir = config.root;
				await cleanFunctions();

				outDir = new URL(config.outDir, rootDir);

				let session = config.session;

				if (session !== false && !session?.driver) {
					logger.info('Enabling sessions with Netlify Blobs');

					session = {
						driver: sessionDrivers.netlifyBlobs({
							name: 'astro-sessions',
							consistency: 'strong',
						}),
						cookie: session?.cookie,
						ttl: session?.ttl,
					};
				}

				const features =
					typeof integrationConfig?.devFeatures === 'boolean'
						? {
								images: integrationConfig.devFeatures,
								environmentVariables: integrationConfig.devFeatures,
								edgeFunctions: integrationConfig.devFeatures,
							}
						: {
								images: integrationConfig?.devFeatures?.images ?? true,
								environmentVariables: integrationConfig?.devFeatures?.environmentVariables ?? false,
								edgeFunctions: integrationConfig?.devFeatures?.edgeFunctions ?? true,
							};

				const vitePluginOptions: NetlifyPluginOptions = {
					images: {
						// If features is an object, use the `images` property
						// Otherwise, use the boolean value of `features`, defaulting to true
						enabled: features.images,
						remoteURLPatterns: remoteImagesFromAstroConfig(config, logger),
					},
					environmentVariables: {
						// If features is an object, use the `environmentVariables` property
						// Otherwise, use the boolean value of `features`, defaulting to false
						enabled: features.environmentVariables,
					},
					edgeFunctions: {
						enabled: features.edgeFunctions,
					},
				};

				updateConfig({
					outDir,
					build: {
						redirects: false,
						client: outDir,
						server: ssrBuildDir(),
					},
					session,
					vite: {
						plugins: [
							netlifyVitePlugin(vitePluginOptions),
							createConfigPlugin({
								middlewareSecret,
								cacheOnDemandPages: !!integrationConfig?.cacheOnDemandPages,
							}),
						],
						server: {
							watch: {
								ignored: [fileURLToPath(new URL('./.netlify/**', rootDir))],
							},
						},
					},
					image: {
						service: {
							// defaults to true, so should only be disabled if the user has
							// explicitly set false
							entrypoint:
								integrationConfig?.imageCDN === false ||
								// In dev, if the vite plugin's image proxy isn't enabled, don't try to use the Netlify service since it won't work
								(command === 'dev' && vitePluginOptions?.images?.enabled === false)
									? undefined
									: '@astrojs/netlify/image-service.js',
						},
					},
				});
			},
			'astro:routes:resolved': (params) => {
				routes = params.routes;
			},
			'astro:config:done': async (params) => {
				rootDir = params.config.root;
				_config = params.config;

				const useStaticHeaders = integrationConfig?.staticHeaders ?? false;

				params.setAdapter({
					name: '@astrojs/netlify',
					entrypointResolution: 'auto',
					serverEntrypoint: '@astrojs/netlify/ssr-function.js',
					adapterFeatures: {
						middlewareMode,
						staticHeaders: useStaticHeaders,
					},
					supportedAstroFeatures: {
						hybridOutput: 'stable',
						staticOutput: 'stable',
						serverOutput: 'stable',
						sharpImageService: 'stable',
						envGetSecret: 'stable',
					},
					client: {
						internalFetchHeaders: (): Record<string, string> => {
							const deployId = process.env.DEPLOY_ID;
							if (deployId) {
								return { 'X-Netlify-Deploy-ID': deployId };
							}
							return {};
						},
						assetQueryParams: process.env.DEPLOY_ID
							? new URLSearchParams({ dpl: process.env.DEPLOY_ID })
							: undefined,
					},
				});

				// Read buildOutput AFTER setAdapter() so we get the value that setAdapter()
				// may have updated. Destructuring before setAdapter() would capture a stale
				// 'static' snapshot even when setAdapter() upgrades it to 'server'.
				finalBuildOutput = params.buildOutput;
			},
			'astro:build:generated': ({ routeToHeaders }) => {
				staticHeadersMap = routeToHeaders;
			},
			'astro:build:ssr': async ({ middlewareEntryPoint }) => {
				astroMiddlewareEntryPoint = middlewareEntryPoint;
			},
			'astro:build:done': async ({ assets, dir, logger }) => {
				await writeRedirects(routes, dir, finalBuildOutput, assets);
				logger.info('Emitted _redirects');

				if (finalBuildOutput !== 'static') {
					let notFoundContent = undefined;
					try {
						notFoundContent = await readFile(new URL('./404.html', dir), 'utf8');
					} catch {}
					await writeSSRFunction({
						logger,
						root: _config.root,
						serverEntry: _config.build.serverEntry,
						notFoundContent,
					});
					logger.info(useNetlifyServer ? 'Generated Netlify Server' : 'Generated SSR Function');
				}
				if (astroMiddlewareEntryPoint) {
					await writeMiddleware({
						entrypoint: astroMiddlewareEntryPoint,
						serverEntry: _config.build.serverEntry,
					});
					logger.info('Generated Middleware Edge Function');
				}

				await writeNetlifyFrameworkConfig(
					_config,
					staticHeadersMap,
					logger,
					useNetlifyServer && finalBuildOutput !== 'static',
				);
				await writeSkewProtectionConfig(_config);
			},

			// local dev
			'astro:server:setup': async ({ server }) => {
				const existingSessionModule = server.moduleGraph.getModuleById('astro:sessions');
				// if we're restarting the server, we need to recreate the session
				// module because blobs will have new ports
				if (existingSessionModule) {
					server.moduleGraph.invalidateModule(existingSessionModule);
				}

				const clientLocalsSymbol = Symbol.for('astro.locals');

				server.middlewares.use((req, _res, next) => {
					Reflect.set(req, clientLocalsSymbol, {
						netlify: { context: getLocalDevNetlifyContext(req) },
					});
					next();
				});
			},
		},
	};
}
