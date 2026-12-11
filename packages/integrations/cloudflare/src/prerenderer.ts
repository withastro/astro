import type {
	AstroConfig,
	AstroBuildOutputDirectories,
	AstroPrerenderer,
	StaticPathsResult,
} from 'astro';
import { preview, createLogger, type PreviewServer as VitePreviewServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { cloudflare as cfVitePlugin, type PluginConfig } from '@cloudflare/vite-plugin';
import { serializeRouteData, deserializeRouteData } from 'astro/app/manifest';
import type { StaticPathsResponse, PrerenderRequest } from './prerender-types.js';
import {
	STATIC_PATHS_ENDPOINT,
	PRERENDER_ENDPOINT,
	PRERENDER_SERVER_URL_KEY,
} from './utils/prerender-constants.js';
import { readFramedPrerenderResponse } from './utils/prerender-response.js';
import { buildServerUrl } from './utils/server-url.js';

interface CloudflarePrerendererOptions {
	root: AstroConfig['root'];
	outputDirectories: AstroBuildOutputDirectories;
	base: AstroConfig['base'];
	trailingSlash: AstroConfig['trailingSlash'];
	cfPluginConfig: PluginConfig;
}

/**
 * Creates a prerenderer that uses Cloudflare's workerd runtime via a preview server.
 * This allows prerendering to happen in the same runtime that will serve the pages.
 */
export function createCloudflarePrerenderer({
	root,
	outputDirectories,
	base,
	trailingSlash,
	cfPluginConfig,
}: CloudflarePrerendererOptions): AstroPrerenderer {
	const clientDir = outputDirectories.client;
	const prerenderDir = outputDirectories.prerender;
	let previewServer: VitePreviewServer | undefined;
	let serverUrl: string;

	return {
		name: '@astrojs/cloudflare:prerenderer',

		async setup() {
			// Ensure client dir exists (CF plugin expects it for assets)
			await mkdir(clientDir, { recursive: true });

			// Create a custom logger that filters out internal HTTP request logs (e.g. "POST /__astro_prerender 200 OK")
			// from the Cloudflare vite plugin while still allowing user console.log output to pass through.
			// We strip ANSI codes before testing because the Cloudflare vite plugin wraps messages in color codes.
			const defaultLogger = createLogger('info');
			// eslint-disable-next-line no-control-regex
			const ansiRe = /\x1b\[[0-9;]*m/g;
			const astroRequestLogRe = /^(?:GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+\/__astro_/;
			const customLogger: ReturnType<typeof createLogger> = {
				...defaultLogger,
				info(msg, opts) {
					if (astroRequestLogRe.test(msg.replace(ansiRe, ''))) return;
					defaultLogger.info(msg, opts);
				},
			};

			// The prerender worker config emitted by the build is already resolved for
			// `CLOUDFLARE_ENV`, but the Cloudflare Vite plugin applies it again when reading
			// that config in preview mode and warns that the environment is missing.
			// An empty string (rather than `delete`) also overrides any value Vite's
			// `loadEnv()` would read from `.env` files.
			// See https://github.com/withastro/astro/issues/18712
			const cloudflareEnv = process.env.CLOUDFLARE_ENV;
			process.env.CLOUDFLARE_ENV = '';
			try {
				previewServer = await preview({
					configFile: false,
					base,
					appType: 'mpa',
					build: {
						outDir: fileURLToPath(prerenderDir),
					},
					root: fileURLToPath(root),
					customLogger,
					preview: {
						host: 'localhost',
						port: 0, // Let the OS pick a free port
						open: false,
					},
					plugins: [cfVitePlugin({ ...cfPluginConfig, viteEnvironment: { name: 'prerender' } })],
				});
			} finally {
				if (cloudflareEnv === undefined) {
					delete process.env.CLOUDFLARE_ENV;
				} else {
					process.env.CLOUDFLARE_ENV = cloudflareEnv;
				}
			}

			const address = previewServer.httpServer.address();
			if (address && typeof address === 'object') {
				// Derive the URL from the address we ACTUALLY bound — never by re-stating
				// "localhost". That hostname would be resolved a second time, independently
				// of the resolution `listen()` just used, and nothing makes the two agree:
				// on some Linux hosts `listen()` binds ::1 while `fetch()` dials 127.0.0.1,
				// and every prerender request fails with ECONNREFUSED on a random port.
				serverUrl = buildServerUrl(address);
				// The `cloudflare-binding` build image service sends images to this server.
				(globalThis as Record<symbol, unknown>)[PRERENDER_SERVER_URL_KEY] = serverUrl;
			} else {
				throw new Error(
					'Failed to start the Cloudflare prerender server. The preview server did not return a valid address. ' +
						'This is likely a bug in @astrojs/cloudflare. Please file an issue at https://github.com/withastro/astro/issues',
				);
			}
		},

		async getStaticPaths(): Promise<StaticPathsResult> {
			// Call the workerd endpoint to get static paths
			const response = await fetch(`${serverUrl}${STATIC_PATHS_ENDPOINT}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
			});

			if (!response.ok) {
				const body = await response.text();
				const details = body ? `\n${body}` : '';
				throw new Error(
					`Failed to get static paths from the Cloudflare prerender server (${response.status}: ${response.statusText}).${details}`,
				);
			}

			const data: StaticPathsResponse = await response.json();

			// Deserialize the routes
			const paths = data.paths.map(({ pathname, route, cacheKey }) => ({
				pathname,
				route: deserializeRouteData(route),
				cacheKey,
			}));
			return { paths, metadata: data.metadata };
		},

		async render(request, { routeData }) {
			const body: PrerenderRequest = {
				url: request.url,
				routeData: serializeRouteData(routeData, trailingSlash),
			};

			const response = await fetch(`${serverUrl}${PRERENDER_ENDPOINT}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
				redirect: 'manual',
			});

			// Check for prerender errors surfaced by the workerd handler via header
			// (the response body may be stripped by the Vite preview server).
			// Only the header marks a failure: pages may intentionally return
			// non-2xx responses while prerendering (e.g. a custom 404 page).
			const prerenderError = response.headers.get('x-astro-prerender-error');
			if (prerenderError) {
				throw new Error(`Failed to prerender ${request.url}: ${prerenderError}`);
			}

			return readFramedPrerenderResponse(response);
		},

		async teardown() {
			delete (globalThis as Record<symbol, unknown>)[PRERENDER_SERVER_URL_KEY];
			if (previewServer) {
				await previewServer.close();
				// Release reference to allow garbage collection
				previewServer = undefined;
			}
		},
	};
}
