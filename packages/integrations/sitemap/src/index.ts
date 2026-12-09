import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroConfig, AstroIntegration, IntegrationResolvedRoute } from 'astro';
import type { EnumChangefreq, LinkItem as LinkItemBase, SitemapItemLoose } from 'sitemap';
import { ZodError } from 'zod/v4';

import { generateSitemap } from './generate-sitemap.js';
import { validateOptions } from './validate-options.js';
import { writeSitemap } from './write-sitemap.js';
import { writeSitemapChunk } from './write-sitemap-chunk.js';

export { EnumChangefreq as ChangeFreqEnum } from 'sitemap';

export type ChangeFreq = `${EnumChangefreq}`;
export type SitemapItem = Pick<
	SitemapItemLoose,
	'url' | 'lastmod' | 'changefreq' | 'priority' | 'links'
>;
export type LinkItem = LinkItemBase;

export type SitemapOptions =
	| {
			filenameBase?: string;
			filter?(page: string): boolean;
			customSitemaps?: string[];
			customPages?: string[];

			i18n?: {
				defaultLocale: string;
				locales: Record<string, string>;
			};
			// number of entries per sitemap file
			entryLimit?: number;
			// sitemap specific
			changefreq?: ChangeFreq;
			lastmod?: Date;
			priority?: number;

			// called for each sitemap item just before to save them on disk, sync or async
			serialize?(item: SitemapItem): SitemapItem | Promise<SitemapItem | undefined> | undefined;

			xslURL?: string;
			chunks?: Record<
				string,
				(item: SitemapItem) => SitemapItem | Promise<SitemapItem | undefined> | undefined
			>;
			// namespace configuration
			namespaces?: {
				news?: boolean;
				xhtml?: boolean;
				image?: boolean;
				video?: boolean;
			};
	  }
	| undefined;

function formatConfigErrorMessage(err: ZodError) {
	const errorList = err.issues.map((issue) => ` ${issue.path.join('.')}  ${issue.message + '.'}`);
	return errorList.join('\n');
}

const PKG_NAME = '@astrojs/sitemap';
const STATUS_CODE_PAGES = new Set(['404', '500']);

const isStatusCodePage = (locales: string[]) => {
	const statusPathNames = new Set(
		locales
			.flatMap((locale) => [...STATUS_CODE_PAGES].map((page) => `${locale}/${page}`))
			.concat([...STATUS_CODE_PAGES]),
	);

	return (pathname: string): boolean => {
		if (pathname.endsWith('/')) {
			pathname = pathname.slice(0, -1);
		}
		if (pathname.startsWith('/')) {
			pathname = pathname.slice(1);
		}
		return statusPathNames.has(pathname);
	};
};
const createPlugin = (options?: SitemapOptions): AstroIntegration => {
	let _routes: Array<IntegrationResolvedRoute>;
	let config: AstroConfig;

	return {
		name: PKG_NAME,

		hooks: {
			'astro:routes:resolved': ({ routes }) => {
				_routes = routes;
			},

			'astro:config:done': async ({ config: cfg }) => {
				config = cfg;
			},

			'astro:build:done': async ({ dir, pages, logger }) => {
				try {
					if (!config.site) {
						logger.warn(
							'The Sitemap integration requires the `site` astro.config option. Skipping.',
						);
						return;
					}

					const opts = validateOptions(config.site, options);

					const {
						filenameBase,
						filter,
						customPages,
						customSitemaps,
						serialize,
						entryLimit,
						chunks,
					} = opts;
					const outFile = `${filenameBase}-index.xml`;
					const finalSiteUrl = new URL(config.base, config.site);
					const shouldIgnoreStatus = isStatusCodePage(Object.keys(opts.i18n?.locales ?? {}));
					let pageUrls = pages
						.filter((p) => !shouldIgnoreStatus(p.pathname))
						.map((p) => {
							if (p.pathname !== '' && !finalSiteUrl.pathname.endsWith('/'))
								finalSiteUrl.pathname += '/';
							if (p.pathname.startsWith('/')) p.pathname = p.pathname.slice(1);
							const fullPath = finalSiteUrl.pathname + p.pathname;
							return new URL(fullPath, finalSiteUrl).href;
						});

					const addRouteUrl = (
						urls: string[],
						r: IntegrationResolvedRoute,
						params?: Record<string, string | undefined>,
					): void => {
						/**
						 * Dynamic URLs have entries with `undefined` pathnames,
						 * so they need the params of a built page
						 */
						if (r.pathname || params) {
							const routePath = r.generate(params ?? r.pathname);
							if (shouldIgnoreStatus(routePath)) return;

							// `finalSiteUrl` may end with a trailing slash
							// or not because of base paths.
							let fullPath = finalSiteUrl.pathname;
							if (fullPath.endsWith('/')) fullPath += routePath.substring(1);
							else fullPath += routePath;

							const newUrl = new URL(fullPath, finalSiteUrl).href;

							if (config.trailingSlash === 'never') {
								urls.push(newUrl);
							} else if (config.build.format === 'directory' && !newUrl.endsWith('/')) {
								urls.push(newUrl + '/');
							} else {
								urls.push(newUrl);
							}
						}
					};

					// Only expose pages, not endpoints or redirects
					const pageRoutes = _routes.filter((r) => r.type === 'page');

					// Params of each built page of a dynamic route, so that its i18n
					// fallback routes (e.g. /fr/blog/[slug]) can be listed too
					const builtParams = new Map<IntegrationResolvedRoute, Record<string, string | undefined>[]>();
					if (pageRoutes.some((r) => r.params.length > 0 && r.fallbackRoutes?.length)) {
						for (const { pathname } of pages) {
							const pagePath = pathname.startsWith('/') ? pathname : `/${pathname}`;
							const r = pageRoutes.find((route) => route.patternRegex.test(pagePath));
							if (!r || r.params.length === 0 || !r.fallbackRoutes?.length) continue;
							const match = r.patternRegex.exec(pagePath)!;
							const params = Object.fromEntries(
								r.params.map((key, i) => [key.replace(/^\.\.\./, ''), match[i + 1]]),
							);
							const routeParams = builtParams.get(r) ?? [];
							routeParams.push(params);
							builtParams.set(r, routeParams);
						}
					}

					const routeUrls = pageRoutes.reduce<string[]>((urls, r) => {
						addRouteUrl(urls, r);

						// Include i18n fallback routes (e.g. /fr/ falling back to /en/)
						for (const fallbackRoute of r.fallbackRoutes ?? []) {
							addRouteUrl(urls, fallbackRoute);
							for (const params of builtParams.get(r) ?? []) {
								addRouteUrl(urls, fallbackRoute, params);
							}
						}

						return urls;
					}, []);

					pageUrls = Array.from(new Set([...pageUrls, ...routeUrls, ...(customPages ?? [])]));

					if (filter) {
						pageUrls = pageUrls.filter((value) => filter(value));
					}

					if (pageUrls.length === 0) {
						logger.warn(`No pages found!\n\`${outFile}\` not created.`);
						return;
					}

					let urlData = generateSitemap(pageUrls, finalSiteUrl.href, opts);

					if (serialize) {
						try {
							const serializedUrls: SitemapItem[] = [];
							for (const item of urlData) {
								const serialized = await Promise.resolve(serialize(item));
								if (serialized) {
									serializedUrls.push(serialized);
								}
							}
							if (serializedUrls.length === 0) {
								logger.warn('No pages found!');
								return;
							}
							urlData = serializedUrls;
						} catch (err) {
							logger.error(`Error serializing pages\n${(err as any).toString()}`);
							return;
						}
					}

					const destDir = fileURLToPath(dir);
					const lastmod = opts.lastmod?.toISOString();
					const xslURL = opts.xslURL ? new URL(opts.xslURL, finalSiteUrl).href : undefined;

					if (chunks) {
						try {
							const matchedItemIndexes = new Set<number>();
							const chunksItem: Record<string, SitemapItem[]> = {};
							for (const [key, cb] of Object.entries(chunks)) {
								// Create a new, separate collection for each key
								const collection: SitemapItem[] = [];

								for (const [index, item] of urlData.entries()) {
									// Await the asynchronous operation
									const collect = await Promise.resolve(cb(item));
									if (collect) {
										collection.push(collect);
										matchedItemIndexes.add(index);
									}
								}

								// Assign the specific collection to its key
								chunksItem[key] = collection;
							}
							const unmatchedItems = urlData.filter((_, index) => !matchedItemIndexes.has(index));
							chunksItem['pages'] = chunksItem['pages']?.concat(unmatchedItems) ?? unmatchedItems;
							// Process each chunk here
							await writeSitemapChunk({
								filenameBase,
								hostname: finalSiteUrl.href,
								sitemapHostname: finalSiteUrl.href,
								sourceData: chunksItem,
								destinationDir: destDir,
								publicBasePath: config.base,
								customSitemaps,
								limit: entryLimit,
								xslURL,
								lastmod,
								namespaces: opts.namespaces,
							});
							logger.info(`\`${outFile}\` created at \`${path.relative(process.cwd(), destDir)}\``);
							return;
						} catch (err) {
							logger.error(`Error chunking sitemaps\n${(err as any).toString()}`);
							return;
						}
					}
					await writeSitemap({
						filenameBase: filenameBase,
						hostname: finalSiteUrl.href,
						destinationDir: destDir,
						publicBasePath: config.base,
						sourceData: urlData,
						limit: entryLimit,
						customSitemaps,
						xslURL: xslURL,
						lastmod,
						namespaces: opts.namespaces,
					});
					logger.info(`\`${outFile}\` created at \`${path.relative(process.cwd(), destDir)}\``);
				} catch (err) {
					if (err instanceof ZodError) {
						logger.warn(formatConfigErrorMessage(err));
					} else {
						throw err;
					}
				}
			},
		},
	};
};

export default createPlugin;
