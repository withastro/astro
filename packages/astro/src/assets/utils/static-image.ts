import {
	fileExtension,
	joinPaths,
	prependForwardSlash,
	removeBase,
} from '@astrojs/internal-helpers/path';
import type { AssetsPrefix } from '../../core/app/types.js';
import type { ImageMetadata, ImageTransform, SerializedStaticImage } from '../types.js';
import { getAssetsPrefix } from './getAssetsPrefix.js';
import { hashTransform, propsToFilename } from './hash.js';
import { isESMImportedImage } from './imageKind.js';
import { createPlaceholderURL, stringifyPlaceholderURL } from './url.js';

/** Output layout of build-time images. */
export interface StaticImageConfig {
	base: string;
	assetsPrefix?: AssetsPrefix;
	assetsDir: string;
}

export interface ResolveStaticImageOptions extends StaticImageConfig {
	serviceEntrypoint: string;
	assetQueryParams?: URLSearchParams;
}

// Must stay deterministic: each runtime resolves images on its own and the build dedupes by hash.
export function resolveStaticImage(
	options: ImageTransform,
	hashProperties: string[],
	originalFSPath: string | undefined,
	config: ResolveStaticImageOptions,
): { url: string; image: SerializedStaticImage } {
	const { src } = options;
	const isImported = isESMImportedImage(src);
	const originalSrc = isImported ? src.src : src;
	const assetPrefix = getAssetsPrefix(fileExtension(originalSrc), config.assetsPrefix);

	const finalOriginalPath = isImported
		? removeBase(originalSrc, assetPrefix || config.base)
		: removeBase(removeBase(originalSrc, config.base), assetPrefix);

	const hash = hashTransform(options, config.serviceEntrypoint, hashProperties);

	const finalFilePath = prependForwardSlash(
		joinPaths(
			isImported ? '' : config.assetsDir,
			prependForwardSlash(propsToFilename(finalOriginalPath, options, hash)),
		),
	);

	const url = createPlaceholderURL(
		config.assetsPrefix
			? encodeURI(joinPaths(assetPrefix, finalFilePath))
			: encodeURI(prependForwardSlash(joinPaths(config.base, finalFilePath))),
	);
	if (config.assetQueryParams) {
		config.assetQueryParams.forEach((value, key) => {
			url.searchParams.set(key, value);
		});
	}

	return {
		url: stringifyPlaceholderURL(url),
		image: {
			originalPath: finalOriginalPath,
			hash,
			finalPath: finalFilePath,
			originalSrcPath: originalFSPath,
			// SVG imports are component functions carrying image metadata. Copy the metadata to a plain
			// object so the transform can be structured-cloned out of parallel prerender workers.
			transform:
				typeof options.src === 'function'
					? { ...options, src: { ...(options.src as ImageMetadata) } }
					: options,
		},
	};
}
