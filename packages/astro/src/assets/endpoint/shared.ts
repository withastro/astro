// @ts-expect-error
import { imageConfig } from 'astro:assets';
import { isRemotePath, removeQueryString } from '@astrojs/internal-helpers/path';
import { isRemoteAllowed } from '@astrojs/internal-helpers/remote';
import * as mime from 'mrmime';
import { getConfiguredImageService } from '../internal.js';
import { etag } from '../utils/etag.js';
import { inferSourceFormat } from '../utils/inferSourceFormat.js';
import { fetchWithRedirects } from '../utils/redirectValidation.js';
import type { AstroRuntimeLogger } from '../../types/public/context.js';

const isLocal = (url: string) => {
	const hostname = new URL(url).hostname;
	return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
};

export type RemoteImageLoadResult =
	| { kind: 'loaded'; buffer: Buffer }
	| { kind: 'forbidden'; url: string }
	| { kind: 'http-error'; status: number }
	| { kind: 'fetch-error'; error: unknown };

class DisallowedRedirectError extends Error {
	targetUrl: string;
	constructor(targetUrl: string) {
		super(`Redirect to ${targetUrl} is not an allowed remote location.`);
		this.targetUrl = targetUrl;
	}
}

export async function loadRemoteImage(src: URL): Promise<RemoteImageLoadResult> {
	try {
		const res = await fetchWithRedirects({
			url: src,
			imageConfig,
			onDisallowedRedirect: (_current, target) => new DisallowedRedirectError(target),
		});

		// Local URLs are allowed by default
		if (!isRemoteAllowed(res.url, imageConfig) && !isLocal(res.url)) {
			return { kind: 'forbidden', url: res.url };
		}

		if (!res.ok) {
			return { kind: 'http-error', status: res.status };
		}

		return { kind: 'loaded', buffer: Buffer.from(await res.arrayBuffer()) };
	} catch (error) {
		if (error instanceof DisallowedRedirectError) {
			return { kind: 'forbidden', url: error.targetUrl };
		}
		return { kind: 'fetch-error', error };
	}
}

export type LocalImageLoadResult =
	| { kind: 'loaded'; buffer: Buffer }
	| { kind: 'invalid-path' }
	| { kind: 'not-found' }
	| { kind: 'failed' };

export const handleImageRequest = async ({
	request,
	loadLocalImage,
	logger,
}: {
	request: Request;
	loadLocalImage: (src: string, baseUrl: URL) => Promise<LocalImageLoadResult>;
	logger: AstroRuntimeLogger;
}) => {
	const imageService = await getConfiguredImageService();

	if (!('transform' in imageService)) {
		throw new Error('Configured image service is not a local service');
	}

	const url = new URL(request.url);
	const transform = await imageService.parseURL(url, imageConfig, logger);

	if (!transform?.src) {
		return new Response('Invalid request', { status: 400 });
	}

	// Reject requests that attempt to convert a non-SVG source to SVG output.
	// This mirrors the same guard in verifyOptions() that protects the <Image> component path.
	if (transform.format === 'svg') {
		const sourceFormat = inferSourceFormat(transform.src);
		if (sourceFormat !== 'svg') {
			return new Response('Cannot convert non-SVG source to SVG format', { status: 403 });
		}
	}

	let inputBuffer: Buffer | undefined = undefined;

	if (isRemotePath(transform.src)) {
		if (!isRemoteAllowed(transform.src, imageConfig)) {
			return new Response('Forbidden', { status: 403 });
		}

		const result = await loadRemoteImage(new URL(transform.src));
		switch (result.kind) {
			case 'forbidden':
				logger.error(
					`Remote image ${transform.src} resolved to ${result.url}, which is not an allowed remote location.`,
				);
				return new Response('Forbidden', { status: 403 });
			case 'http-error':
				logger.error(
					`Could not fetch remote image ${transform.src}: received status ${result.status}.`,
				);
				return result.status === 404
					? new Response('Not Found', { status: 404 })
					: new Response('Bad Gateway', { status: 502 });
			case 'fetch-error': {
				const { error } = result;
				const cause = error instanceof Error && error.cause ? ` (${error.cause})` : '';
				logger.error(`Could not fetch remote image ${transform.src}: ${error}${cause}`);
				return new Response('Bad Gateway', { status: 502 });
			}
			case 'loaded':
				inputBuffer = result.buffer;
		}
	} else {
		const result = await loadLocalImage(removeQueryString(transform.src), url);
		switch (result.kind) {
			case 'invalid-path':
				return new Response('Invalid request', { status: 400 });
			case 'not-found':
				return new Response('Not Found', { status: 404 });
			case 'failed':
				return new Response('Internal Server Error', { status: 500 });
			case 'loaded':
				inputBuffer = result.buffer;
		}
	}

	if (!inputBuffer) {
		return new Response('Internal Server Error', { status: 500 });
	}

	const { data, format } = await imageService.transform(
		inputBuffer,
		transform,
		imageConfig,
		logger,
	);

	return new Response(data as Uint8Array<ArrayBuffer>, {
		status: 200,
		headers: {
			'Content-Type': mime.lookup(format) ?? `image/${format}`,
			'Cache-Control': 'public, max-age=31536000',
			ETag: etag(data.toString()),
			Date: new Date().toUTCString(),
		},
	});
};
