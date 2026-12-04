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
 * and checks whether it is a directory.
 *
 * Returns `isDirectory: false` if the resolved path escapes the client root
 * (e.g. via `..` path traversal segments).
 */
export function resolveStaticPath(client: string, urlPath: string) {
	const filePath = path.join(client, urlPath);
	const resolved = path.resolve(filePath);
	const resolvedClient = path.resolve(client);

	// Prevent path traversal: if the resolved path is outside the client
	// directory, treat it as non-existent rather than probing the filesystem.
	if (resolved !== resolvedClient && !resolved.startsWith(resolvedClient + path.sep)) {
		return { filePath: resolved, isDirectory: false };
	}

	let isDirectory = false;
	try {
		isDirectory = fs.lstatSync(filePath).isDirectory();
	} catch {}

	return { filePath: resolved, isDirectory };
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
			const { isDirectory } = resolveStaticPath(client, fsPath);

			const hasSlash = urlPath.endsWith('/');
			let pathname = urlPath;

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
				if (routeData && routeData.prerender) {
					// Headers are keyed by base-less route paths. Dynamic routes built with
					// `trailingSlash: "always"` are stored with a trailing slash (e.g. "/one/"),
					// others without (e.g. "/one"), so strip config.base and the trailing slash
					// from both sides before comparing.
					const baselessPathname = prependForwardSlash(
						removeTrailingForwardSlash(app.removeBase(urlPath)),
					);
					const matchedRoute = headersMap.find(
						(header) =>
							prependForwardSlash(removeTrailingForwardSlash(header.pathname)) === baselessPathname,
					);
					if (matchedRoute) {
						for (const header of matchedRoute.headers) {
							res.setHeader(header.key, header.value);
						}
					}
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
			const stream = send(req, normalizedPathname, {
				root: client,
				dotfiles: normalizedPathname.startsWith('/.well-known/') ? 'allow' : 'deny',
				// When build.format is 'file' or 'preserve', pages are output as
				// `page.html` instead of `page/index.html`. Tell `send` to try
				// appending `.html` so that clean URLs like `/about` resolve to
				// `/about.html` on disk.
				extensions:
					app.manifest.buildFormat === 'file' || app.manifest.buildFormat === 'preserve'
						? ['html']
						: [],
			});

			const isHashedAsset = normalizedPathname.startsWith(`/${app.manifest.assetsDir}/`);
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
					// Error responses (e.g. 412, 416) must not carry the immutable header
					// set in the `headers` listener, which would poison CDN caches.
					if (isHashedAsset) {
						res.removeHeader('Cache-Control');
					}
					res.writeHead(status);
					res.end(status >= 500 ? 'Internal server error' : '');
					return;
				}
				// File not found, forward to the SSR handler
				ssr();
			});
			stream.on('file', () => {
				forwardError = true;
			});
			// The `headers` event fires before `send` handles 304 and HEAD responses,
			// so those keep the immutable header too (#18945). Error responses emitted
			// afterwards strip it again in the `error` listener above.
			stream.on('headers', () => {
				if (isHashedAsset) {
					res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
				}
			});
			stream.pipe(res);
		} else {
			ssr();
		}
	};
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
