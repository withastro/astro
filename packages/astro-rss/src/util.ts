import type { RSSOptions } from './index.js';

/**
 * Normalize URL to its canonical form. Only the path is normalized: a query string or
 * fragment is kept as written.
 */
export function createCanonicalURL(
	url: string,
	trailingSlash?: RSSOptions['trailingSlash'],
	base?: string,
): string {
	const suffixStart = url.search(/[?#]/);
	const suffix = suffixStart === -1 ? '' : url.slice(suffixStart);
	let pathname = suffixStart === -1 ? url : url.slice(0, suffixStart);

	pathname = pathname.replace(/\/index.html$/, ''); // index.html is not canonical
	if (!getUrlExtension(pathname)) {
		// add trailing slash if there’s no extension or `trailingSlash` is true
		pathname = pathname.replace(/\/*$/, '/');
	}

	pathname = pathname.replace(/\/+/g, '/'); // remove duplicate slashes (URL() won’t)

	const canonicalUrl = new URL(pathname + suffix, base);
	const { search, hash } = canonicalUrl;
	canonicalUrl.search = '';
	canonicalUrl.hash = '';
	let href = canonicalUrl.href;
	if (trailingSlash === false) {
		// remove the trailing slash
		href = href.replace(/\/*$/, '');
	}
	return href + search + hash;
}

/** Check if a URL is already valid */
export function isValidURL(url: string): boolean {
	try {
		new URL(url);
		return true;
	} catch {}
	return false;
}

function getUrlExtension(url: string) {
	const lastDot = url.lastIndexOf('.');
	const lastSlash = url.lastIndexOf('/');
	return lastDot > lastSlash ? url.slice(lastDot + 1) : '';
}
