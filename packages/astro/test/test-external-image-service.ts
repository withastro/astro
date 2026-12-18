import { fileURLToPath } from 'node:url';
import type { ExternalImageService } from '../dist/types/public/index.js';

/**
 * Stub external image service (like a CDN): the original file is fetched at request time
 * from the deployed site, so it must stay in the build output.
 */
export function testExternalImageService() {
	return { entrypoint: fileURLToPath(import.meta.url), config: {} };
}

const service: ExternalImageService = {
	getURL(options) {
		const src = typeof options.src === 'string' ? options.src : options.src.src;
		return `/.cdn/images?url=${encodeURIComponent(src)}&w=${options.width ?? ''}`;
	},
};

export default service;
