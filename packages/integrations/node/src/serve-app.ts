import { AsyncLocalStorage } from 'node:async_hooks';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
	createRequestFromNodeRequest,
	writeResponse,
	getAbortControllerCleanup,
} from 'astro/app/node';
import type { RouteType } from 'astro';
import type { BaseApp } from 'astro/app';
import { removeTrailingForwardSlash } from '@astrojs/internal-helpers/path';
import { resolveClientDir } from './shared.js';
import type { NodeAppHeadersJson, Options, RequestHandler } from './types.js';

const PRERENDERED_ROUTE_TYPES: ReadonlyArray<RouteType> = ['page', 'endpoint'];

/**
 * Shared across every `createAppHandler` call so standalone mode (which builds
 * the handler twice) does not register duplicate `unhandledRejection` listeners
 * with separate AsyncLocalStorage stores. (#18624)
 */
const requestContext = new AsyncLocalStorage<{
	url: string;
	logger: { error: (message: string) => void };
}>();
const abortedRequestErrors = new WeakSet<Error>();
let unhandledRejectionListenerInstalled = false;

/**
 * `fallbackLogger` is the adapter logger of the first handler, used for rejections
 * that happen outside any request.
 */
function installUnhandledRejectionListener(fallbackLogger: { error: (message: string) => void }) {
	if (unhandledRejectionListenerInstalled) return;
	unhandledRejectionListenerInstalled = true;
	process.on('unhandledRejection', (reason) => {
		const store = requestContext.getStore();
		if (!store) {
			const error = reason instanceof Error ? reason.stack || reason.message : String(reason);
			fallbackLogger.error(`Unhandled rejection outside request context\n${error}`);
			process.exitCode = 1;
			return;
		}
		if (reason instanceof Error && abortedRequestErrors.has(reason)) return;
		const error = reason instanceof Error ? reason.stack || reason.message : String(reason);
		store.logger.error(`Unhandled rejection while rendering ${store.url}\n${error}`);
	});
}

/**
 * Read a prerendered error page from disk and return it as a Response.
 * Returns undefined if the file doesn't exist or can't be read.
 */
async function readErrorPageFromDisk(
	client: string,
	status: number,
	headersMap: NodeAppHeadersJson | undefined,
): Promise<Response | undefined> {
	// Try both /404.html and /404/index.html patterns
	const filePaths = [`${status}.html`, `${status}/index.html`];

	for (const filePath of filePaths) {
		const fullPath = path.join(client, filePath);
		// Declare stream outside try so it's accessible in catch for cleanup.
		let stream: ReturnType<typeof createReadStream> | undefined;
		try {
			stream = createReadStream(fullPath);
			// Wait for the stream to open successfully or error
			await new Promise<void>((resolve, reject) => {
				stream!.once('open', () => resolve());
				stream!.once('error', reject);
			});
			const webStream = Readable.toWeb(stream) as ReadableStream;
			const headers = new Headers({ 'Content-Type': 'text/html; charset=utf-8' });
			// With `staticHeaders`, the build moves headers such as the CSP of the
			// prerendered error page into `_headers.json` instead of the HTML.
			const staticHeaders = headersMap?.find(
				(entry) => removeTrailingForwardSlash(entry.pathname) === `/${status}`,
			);
			for (const header of staticHeaders?.headers ?? []) {
				headers.set(header.key, header.value);
			}
			return new Response(webStream, { headers });
		} catch {
			// File doesn't exist or can't be read, try next pattern.
			// Destroy the stream to release the file descriptor if it was
			// partially opened before the error fired.
			stream?.destroy();
		}
	}

	return undefined;
}

/**
 * Creates a Node.js http listener for on-demand rendered pages, compatible with http.createServer and Connect middleware.
 * If the next callback is provided, it will be called if the request does not have a matching route.
 * Intended to be used in both standalone and middleware mode.
 */
export function createAppHandler(
	app: BaseApp,
	options: Options,
	headersMap?: NodeAppHeadersJson,
): RequestHandler {
	const logger = app.adapterLogger;
	installUnhandledRejectionListener(logger);

	const client = resolveClientDir(options);

	// Read prerendered error pages directly from disk instead of fetching over HTTP.
	// This avoids SSRF risks and is more efficient.
	const prerenderedErrorPageFetch = async (url: string): Promise<Response> => {
		const { pathname } = new URL(url);
		if (pathname.endsWith('/404.html') || pathname.endsWith('/404/index.html')) {
			const response = await readErrorPageFromDisk(client, 404, headersMap);
			if (response) return response;
		}
		if (pathname.endsWith('/500.html') || pathname.endsWith('/500/index.html')) {
			const response = await readErrorPageFromDisk(client, 500, headersMap);
			if (response) return response;
		}
		// No file found and no fallback configured - return empty response
		return new Response(null, { status: 404 });
	};

	// Use the configured body size limit. A value of 0 or Infinity disables the limit.
	const effectiveBodySizeLimit =
		options.bodySizeLimit === 0 || options.bodySizeLimit === Number.POSITIVE_INFINITY
			? undefined
			: options.bodySizeLimit;

	return async (req, res, next, locals) => {
		// Tag the exact error object emitted when this request's socket dies so
		// the unhandledRejection listener can tell client disconnects apart from
		// genuine errors that happen to carry the same code (e.g. ECONNRESET
		// from an outbound fetch in user code).
		req.once('error', (error: NodeJS.ErrnoException) => {
			if (error.code === 'ECONNRESET') abortedRequestErrors.add(error);
		});
		let request: Request;
		try {
			request = createRequestFromNodeRequest(req, {
				allowedDomains: app.getAllowedDomains?.() ?? [],
				bodySizeLimit: effectiveBodySizeLimit,
				port: options.port,
			});
		} catch (err) {
			logger.error(`Could not render ${req.url}`);
			console.error(err);
			res.statusCode = 500;
			res.end('Internal Server Error');
			return;
		}

		try {
			// Include prerendered routes so static-mode redirects remain dynamic.
			let routeData = app.match(request, true);
			// Normal matching can select a lower-priority on-demand route when a prerendered route
			// matches first.
			if (routeData?.prerender && PRERENDERED_ROUTE_TYPES.includes(routeData.type)) {
				routeData = app.match(request);
			}
			if (routeData) {
				await requestContext.run({ url: request.url, logger }, async () => {
					const response = await app.render(request, {
						addCookieHeader: true,
						locals,
						routeData,
						prerenderedErrorPageFetch,
					});
					await writeResponse(response, res);
				});
			} else if (next) {
				// Since we're not calling `writeResponse()`, clean up the AbortController and socket listeners
				const cleanup = getAbortControllerCleanup(req);
				if (cleanup) cleanup();
				return next();
			} else {
				await requestContext.run({ url: request.url, logger }, async () => {
					const response = await app.render(request, {
						addCookieHeader: true,
						locals,
						prerenderedErrorPageFetch,
					});
					await writeResponse(response, res);
				});
			}
		} catch (err) {
			// Client disconnected mid-request: the exact error object is tagged
			// in `abortedRequestErrors`, and there is nobody left to respond to.
			if (err instanceof Error && abortedRequestErrors.has(err)) return;
			// Any other failure is a genuine request error. Log it with the
			// request URL, then finish the response: a 500 while the headers are
			// still pending, or terminate the connection once a response has
			// already started.
			const error = err instanceof Error ? err.stack || err.message : String(err);
			logger.error(`Could not render ${request.url}\n${error}`);
			if (!res.headersSent) {
				res.statusCode = 500;
				res.end('Internal Server Error');
			} else {
				res.destroy();
			}
		}
	};
}
