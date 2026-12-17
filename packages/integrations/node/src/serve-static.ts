import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import {
	hasFileExtension,
	isInternalPath,
	removeTrailingForwardSlash,
} from '@astrojs/internal-helpers/path';
import type { BaseApp } from 'astro/app';
import send from 'send';
import { resolveClientDir } from './shared.js';
import type { NodeAppHeadersJson, Options } from './types.js';
import { createRequestFromNodeRequest, getAbortControllerCleanup } from 'astro/app/node';

/**
 * Resolves a URL path to a filesystem path within the client directory,
 * and checks whether it is a directory or a regular file.
 *
 * Returns `isDirectory: false` and `isFile: false` if the resolved path escapes the client root
 * (e.g. via `..` path traversal segments).
 */
export function resolveStaticPath(client: string, urlPath: string) {
	const filePath = path.join(client, urlPath);
	const resolved = path.resolve(filePath);
	const resolvedClient = path.resolve(client);

	// Prevent path traversal: if the resolved path is outside the client
	// directory, treat it as non-existent rather than probing the filesystem.
	if (resolved !== resolvedClient && !resolved.startsWith(resolvedClient + path.sep)) {
		return { filePath: resolved, isDirectory: false, isFile: false };
	}

	let isDirectory = false;
	let isFile = false;
	try {
		const stat = fs.lstatSync(filePath);
		isDirectory = stat.isDirectory();
		isFile = stat.isFile();
	} catch {}

	return { filePath: resolved, isDirectory, isFile };
}

/**
 * Creates a Node.js http listener for static files and prerendered pages.
 * In standalone mode, the static handler is queried first for the static files.
 * If one matching the request path is not found, it relegates to the SSR handler.
 * Intended to be used only in the standalone mode.
 */
export function createStaticHandler(
	app: BaseApp,
	options: Options,
	headersMap: NodeAppHeadersJson | undefined,
) {
	const client = resolveClientDir(options);
	const setStaticHeaders = (res: ServerResponse, baselessPathname: string): boolean => {
		const pathname = prependForwardSlash(removeTrailingForwardSlash(baselessPathname));
		const matchedRoute = headersMap?.find(
			(header) => prependForwardSlash(removeTrailingForwardSlash(header.pathname)) === pathname,
		);
		if (!matchedRoute) return false;
		for (const header of matchedRoute.headers) {
			res.setHeader(header.key, header.value);
		}
		return true;
	};
	/**
	 * @param ssr The SSR handler to be called if the static handler does not find a matching file.
	 */
	return (req: IncomingMessage, res: ServerResponse, ssr: () => unknown) => {
		if (req.url) {
			// There might be cases where the incoming URL has the #, which we want to remove.
			let fullUrl = req.url;
			if (req.url.includes('#')) {
				fullUrl = fullUrl.slice(0, req.url.indexOf('#'));
			}

			const qIndex = fullUrl.indexOf('?');
			const urlPath = qIndex >= 0 ? fullUrl.slice(0, qIndex) : fullUrl;
			const urlQuery = qIndex >= 0 ? fullUrl.slice(qIndex + 1) : '';
			let fsPath = app.removeBase(urlPath);
			try {
				fsPath = decodeURI(fsPath);
			} catch {}
			const { isDirectory, isFile } = resolveStaticPath(client, fsPath);

			const hasSlash = urlPath.endsWith('/');
			let pathname = urlPath;
			let isNotFound = false;

			if (headersMap && headersMap.length > 0) {
				// Skip the body so this throwaway Request doesn't start consuming `req`
				// before the SSR handler reads it (#18561).
				const request = createRequestFromNodeRequest(req, {
					skipBody: true,
					port: options.port,
				});
				const routeData = app.match(request, true);
				// The Request is only used for route matching above. Clean up the
				// socket `close` listener that wireAbortController added, otherwise
				// keep-alive connections accumulate listeners on every request.
				getAbortControllerCleanup(req)?.();
				const baselessPathname = prependForwardSlash(
					removeTrailingForwardSlash(app.removeBase(urlPath)),
				);
				if (!routeData) {
					if (isFile && baselessPathname.endsWith('.html')) {
						// A direct request for a prerendered output file (#18942).
						setStaticHeaders(res, htmlFileToRoutePathname(baselessPathname));
					} else {
						isNotFound = true;
					}
				} else if (routeData.prerender) {
					// Mirrors the fallback in `createAppHandler`: a lower-priority on-demand
					// route renders unbuilt paths of prerendered pages and endpoints.
					const hasOnDemandFallback =
						(routeData.type === 'page' || routeData.type === 'endpoint') && !!app.match(request);
					isNotFound = !setStaticHeaders(res, baselessPathname) && !hasOnDemandFallback;
				}
			}

			switch (app.manifest.trailingSlash) {
				case 'never': {
					// A scheme-relative path is not ours to redirect: echoing it
					// back into `Location` would send the browser to an external
					// host.
					if (isDirectory && urlPath !== '/' && hasSlash && !isSchemeRelativePath(urlPath)) {
						pathname = urlPath.slice(0, -1) + (urlQuery ? '?' + urlQuery : '');
						res.statusCode = 301;
						res.setHeader('Location', pathname);
						return res.end();
					}
					if (isDirectory && !hasSlash) {
						pathname = `${urlPath}/index.html`;
					}
					break;
				}
				case 'ignore': {
					if (isDirectory && !hasSlash) {
						pathname = `${urlPath}/index.html`;
					}
					break;
				}
				case 'always': {
					// trailing slash is not added to "subresources"
					// We check if `urlPath` doesn't contain possible internal paths. This should prevent
					// redirects to unwanted paths
					if (!hasSlash && !hasFileExtension(urlPath) && !isInternalPath(urlPath)) {
						pathname = urlPath + '/' + (urlQuery ? '?' + urlQuery : '');
						res.statusCode = 301;
						res.setHeader('Location', pathname);
						return res.end();
					}
					break;
				}
			}
			// app.removeBase sometimes returns a path without a leading slash
			pathname = prependForwardSlash(app.removeBase(pathname));

			const normalizedPathname = path.posix.normalize(pathname);
			// `send` percent-decodes the path before resolving it, so `%2e%2e` segments
			// collapse there and not in `normalizedPathname`. Path-based rules are
			// checked against the decoded path, which names the file that is served.
			const resolvedPathname = resolveSendPathname(normalizedPathname);
			const stream = send(req, normalizedPathname, {
				root: client,
				dotfiles: resolvedPathname?.startsWith('/.well-known/') ? 'allow' : 'deny',
				// When build.format is 'file' or 'preserve', pages are output as
				// `page.html` instead of `page/index.html`. Tell `send` to try
				// appending `.html` so that clean URLs like `/about` resolve to
				// `/about.html` on disk.
				extensions:
					app.manifest.buildFormat === 'file' || app.manifest.buildFormat === 'preserve'
						? ['html']
						: [],
			});

			let forwardError = false;

			stream.on('error', (err) => {
				if (forwardError) {
					// The `send` library emits errors with a `statusCode` property
					// (e.g. 412 for precondition failures from If-Match / If-Unmodified-Since).
					// Use the real status when available instead of always returning 500.
					const status = 'statusCode' in err ? (err as any).statusCode : 500;
					if (status >= 500) {
						console.error(err.toString());
					}
					res.writeHead(status);
					res.end(status >= 500 ? 'Internal server error' : '');
					return;
				}
				// File not found, forward to the SSR handler
				if (isNotFound) {
					setStaticHeaders(res, '/404');
				}
				ssr();
			});
			stream.on('file', () => {
				forwardError = true;
			});
			// The `stream` event fires only when `send` is actually going to stream
			// the file content (i.e. after all precondition checks like If-Match and
			// If-Unmodified-Since have passed). Setting cache headers here instead of
			// in the `headers` event ensures error responses (e.g. 412) are never
			// sent with immutable cache headers, which would poison CDN caches.
			stream.on('stream', () => {
				if (resolvedPathname?.startsWith(`/${app.manifest.assetsDir}/`)) {
					res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
				}
			});
			stream.pipe(res);
		} else {
			ssr();
		}
	};
}

/**
 * Maps the path of a prerendered `.html` output file to the route pathname it was
 * built from: `/index.html` → `/`, `/docs/index.html` → `/docs`, `/docs.html` → `/docs`.
 */
function htmlFileToRoutePathname(pth: string) {
	const withoutExtension = pth.endsWith('/index.html')
		? pth.slice(0, -'/index.html'.length)
		: pth.slice(0, -'.html'.length);
	return prependForwardSlash(withoutExtension);
}

/**
 * Returns the path that `send` resolves for `pathname`: percent-decoded, with
 * backslashes treated as separators, and with dot segments collapsed.
 *
 * Returns `undefined` when `pathname` is not valid percent-encoding. `send`
 * rejects such paths with a 400, so no file is served for them.
 */
function resolveSendPathname(pathname: string): string | undefined {
	let decoded: string;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return undefined;
	}
	// On Windows, `send` normalizes with `path.win32`, which also splits on `\`.
	return path.posix.normalize(decoded.replaceAll('\\', '/'));
}

function prependForwardSlash(pth: string) {
	return pth.startsWith('/') ? pth : '/' + pth;
}

/**
 * Whether a path is scheme-relative. Browsers fold backslashes to forward
 * slashes when resolving a URL, so `/\host` points at the external host
 * `host`, just like `//host`. Paths under internal prefixes such as
 * `/.well-known/` are not scheme-relative and return false.
 */
function isSchemeRelativePath(pth: string) {
	return pth.slice(0, 2).replace(/\\/g, '/') === '//';
}
