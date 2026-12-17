import type { EnumChangefreq } from 'sitemap';
import type { SitemapItem, SitemapOptions } from './index.js';
import { parseI18nUrl } from './utils/parse-i18n-url.js';

const urlCollator = new Intl.Collator('en', { numeric: true });

/** Construct sitemap.xml given a set of URLs */
export function generateSitemap(pages: string[], finalSiteUrl: string, opts?: SitemapOptions) {
	const { changefreq, priority, lastmod: lastmodSrc, i18n } = opts ?? {};
	// TODO: find way to respect <link rel="canonical"> URLs here
	const urls = [...pages];
	// sort alphabetically so sitemap is same each time. A shared collator gives the same order as
	// `localeCompare(b, 'en', { numeric: true })` without creating a new collator per comparison.
	urls.sort(urlCollator.compare);

	const lastmod = lastmodSrc?.toISOString();

	// Parse URLs for i18n matching later
	const { defaultLocale, locales } = i18n ?? {};
	let getI18nLinks: GetI18nLinks | undefined;
	if (defaultLocale && locales) {
		getI18nLinks = createGetI18nLinks(urls, defaultLocale, locales, finalSiteUrl);
	}

	const urlData: SitemapItem[] = urls.map((url, i) => ({
		url,
		links: getI18nLinks?.(i),
		lastmod,
		priority,
		changefreq: changefreq as EnumChangefreq,
	}));

	return urlData;
}

type GetI18nLinks = (urlIndex: number) => SitemapItem['links'] | undefined;

function createGetI18nLinks(
	urls: string[],
	defaultLocale: string,
	locales: Record<string, string>,
	finalSiteUrl: string,
): GetI18nLinks {
	// `parsedI18nUrls` will have the same length as `urls`, matching correspondingly
	const parsedI18nUrls = urls.map((url) => parseI18nUrl(url, defaultLocale, locales, finalSiteUrl));

	// Group URLs by their path without the locale part, e.g. /en/foo and /es/foo share `/foo`.
	// Done in a single pass so that each URL does not have to scan every other URL.
	const i18nPathToLinks = new Map<string, NonNullable<SitemapItem['links']>>();
	for (let i = 0; i < parsedI18nUrls.length; i++) {
		const parsed = parsedI18nUrls[i];
		if (!parsed) continue;
		let links = i18nPathToLinks.get(parsed.path);
		if (!links) {
			links = [];
			i18nPathToLinks.set(parsed.path, links);
		}
		links.push({
			url: urls[i],
			lang: locales[parsed.locale],
		});
	}

	return (urlIndex) => {
		const i18nUrl = parsedI18nUrls[urlIndex];
		if (!i18nUrl) {
			return undefined;
		}

		const links = i18nPathToLinks.get(i18nUrl.path);
		// If 0 or 1 (which is itself), return undefined to not create any links.
		if (!links || links.length <= 1) {
			return undefined;
		}

		return links;
	};
}
