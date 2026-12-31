import { isRemotePath } from '@astrojs/internal-helpers/path';
import { CONTENT_IMAGE_FLAG } from '../../content/consts.js';
import { VALID_INPUT_FORMATS } from '../consts.js';

export function isLocalImagePath(src: string): boolean {
	// A leading # can be a package import alias, not a fragment.
	if (src.includes('?') || src.includes('#', 1) || src.includes('\0') || isRemotePath(src)) {
		return false;
	}
	const path = src.toLowerCase();
	return VALID_INPUT_FORMATS.some((ext) => path.endsWith(`.${ext}`));
}

/**
 * Resolves an image src from a content file (such as markdown) to a module ID or import that can be resolved by Vite.
 *
 * @param imageSrc The src attribute of an image tag
 * @param filePath The path to the file that contains the image relative to the site root
 * @returns A module id of the image that can be resolved by Vite, or undefined if it is not a local image
 */
export function imageSrcToImportId(imageSrc: string, filePath?: string): string | undefined {
	if (!isLocalImagePath(imageSrc)) {
		return;
	}

	// The import paths are relative to the content (md) file, but when it's actually resolved it will
	// be in a single assets file, so relative paths will no longer work. To deal with this we use
	// a query parameter to store the original path to the file and append a query param flag.
	// This allows our Vite plugin to intercept the import and resolve the path relative to the
	// importer and get the correct full path for the imported image.

	const params = new URLSearchParams(CONTENT_IMAGE_FLAG);
	if (filePath) {
		params.set('importer', filePath);
	}
	return `${imageSrc}?${params.toString()}`;
}
