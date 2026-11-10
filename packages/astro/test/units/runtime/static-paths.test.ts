import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setEnvironment } from '@astrojs/vite-plugin-router/_internal/core/environment/index.js';
import { productionEnvironment } from '@astrojs/vite-plugin-router/_internal/core/environment/production.js';
import { StaticPaths } from '@astrojs/vite-plugin-router/_internal/runtime/prerender/static-paths.js';
import type { StaticPathsApp } from '@astrojs/vite-plugin-router/_internal/runtime/prerender/static-paths.js';
import { ensureAsyncRenderScope } from '@astrojs/runtime/_internal/core/render-scope/node-scope.js';
import { recordReferencedImage } from '@astrojs/runtime/_internal/core/render-scope/record.js';
import { uninstallRenderScope } from '@astrojs/runtime/_internal/core/render-scope/scope.js';

interface MockRouteData {
	route: string;
	pathname: string | undefined;
	prerender: boolean;
	type: string;
	origin?: string;
	pattern: RegExp;
	params: string[];
	component: string;
	generate: (data: { route: string }) => string;
	segments: Array<Array<{ content: string; dynamic: boolean; spread: boolean }>>;
	fallbackRoutes: unknown[];
	isIndex: boolean;
	mockGetStaticPaths?: () => Array<{ params: Record<string, string> }>;
	mockGetCacheKey?: () => Promise<string | number | undefined> | string | number | undefined;
}

/**
 * Creates a minimal mock app for testing StaticPaths. `StaticPaths` only
 * needs `{ manifest }` — the component loader is environment behavior, so a
 * test environment with a mock `getComponentByRoute` is registered for the
 * manifest, and the route cache comes from the manifest-keyed functional core.
 */
function createMockApp({
	routes,
	i18n = undefined,
	incrementalBuild,
}: {
	routes: Array<{ routeData: MockRouteData }>;
	i18n?: undefined;
	incrementalBuild?: boolean;
}): StaticPathsApp {
	const manifest = {
		routes,
		i18n,
		serverLike: false,
		base: '/',
		trailingSlash: 'ignore',
		...(incrementalBuild !== undefined ? { incrementalBuild } : {}),
	} as unknown as StaticPathsApp['manifest'];
	setEnvironment(manifest, {
		...productionEnvironment,
		name: 'test',
		async getComponentByRoute(_manifest: unknown, route: MockRouteData) {
			// Return a mock component with getStaticPaths if route is dynamic
			if (!route.pathname) {
				return {
					getStaticPaths: route.mockGetStaticPaths || (() => []),
				};
			}
			return route.mockGetCacheKey ? { getCacheKey: route.mockGetCacheKey } : {};
		},
	} as any);
	return { manifest };
}

/**
 * Creates segments array from a route pattern.
 */
function createSegments(
	route: string,
): Array<Array<{ content: string; dynamic: boolean; spread: boolean }>> {
	const parts = route.split('/').filter(Boolean);
	return parts.map((part) => {
		if (part.startsWith('[') && part.endsWith(']')) {
			const paramName = part.slice(1, -1);
			return [{ content: paramName, dynamic: true, spread: false }];
		}
		return [{ content: part, dynamic: false, spread: false }];
	});
}

/**
 * Creates a mock route data object.
 */
function createMockRoute({
	pathname,
	prerender = true,
	type = 'page',
	origin = 'project',
	mockGetStaticPaths,
	mockGetCacheKey,
	route = '/[slug]',
}: {
	pathname?: string;
	prerender?: boolean;
	type?: string;
	origin?: string;
	mockGetStaticPaths?: () => Array<{ params: Record<string, string> }>;
	mockGetCacheKey?: () => Promise<string | number | undefined> | string | number | undefined;
	route?: string;
} = {}): { routeData: MockRouteData } {
	// Extract param names from route pattern
	const paramMatches = route.matchAll(/\[([^\]]+)\]/g);
	const params = pathname ? [] : Array.from(paramMatches, (m) => m[1]);

	return {
		routeData: {
			route,
			pathname,
			prerender,
			type,
			origin,
			pattern: new RegExp('^' + route.replace(/\[[^\]]+\]/g, '([^/]+)') + '$'),
			params,
			component: 'src/pages' + route + '.astro',
			generate: (data: { route: string }) => data.route,
			segments: pathname ? [] : createSegments(route),
			fallbackRoutes: [],
			isIndex: false,
			mockGetStaticPaths,
			mockGetCacheKey,
		},
	};
}

describe('StaticPaths', () => {
	describe('getAll()', () => {
		it('should return static paths for static routes', async () => {
			const routes = [
				createMockRoute({ pathname: '/about' }),
				createMockRoute({ pathname: '/contact' }),
			];

			const app = createMockApp({ routes });
			const staticPaths = new StaticPaths(app);
			const paths = await staticPaths.getAll();

			assert.equal(paths.length, 2);
			assert.equal(paths[0].pathname, '/about');
			assert.equal(paths[1].pathname, '/contact');
		});

		it('should return static paths for dynamic routes', async () => {
			const mockGetStaticPaths = () => [
				{ params: { slug: 'post-1' } },
				{ params: { slug: 'post-2' } },
			];

			const routes = [
				createMockRoute({
					pathname: undefined,
					route: '/blog/[slug]',
					mockGetStaticPaths,
				}),
			];

			const app = createMockApp({ routes });
			const staticPaths = new StaticPaths(app);
			const paths = await staticPaths.getAll();

			assert.equal(paths.length, 2);
			assert.equal(paths[0].pathname, '/blog/post-1');
			assert.equal(paths[1].pathname, '/blog/post-2');
		});

		it('should skip non-prerendered routes', async () => {
			const routes = [
				createMockRoute({ pathname: '/ssr-page', prerender: false }),
				createMockRoute({ pathname: '/static-page', prerender: true }),
			];

			const app = createMockApp({ routes });
			const staticPaths = new StaticPaths(app);
			const paths = await staticPaths.getAll();

			assert.equal(paths.length, 1);
			assert.equal(paths[0].pathname, '/static-page');
		});

		it('should handle a large number of static routes without stack overflow', async () => {
			// This test specifically addresses issue #15578
			// The old implementation used spread operator which caused stack overflow
			// with large arrays: allPaths.push(...paths)
			// The fix uses a loop instead: for (const path of paths) allPaths.push(path)

			// Use 200,000 routes to reliably trigger stack overflow with spread operator.
			// The spread operator fails because it tries to pass all array elements as
			// individual arguments to push(), hitting the maximum call stack size limit.
			const largeRouteCount = 200000;
			const routes = [];

			// Create a large number of static routes
			for (let i = 0; i < largeRouteCount; i++) {
				routes.push(createMockRoute({ pathname: `/page-${i}` }));
			}

			const app = createMockApp({ routes });
			const staticPaths = new StaticPaths(app);

			// This should not throw "Maximum call stack size exceeded"
			const paths = await staticPaths.getAll();

			assert.equal(paths.length, largeRouteCount);
			assert.equal(paths[0].pathname, '/page-0');
			assert.equal(paths[largeRouteCount - 1].pathname, `/page-${largeRouteCount - 1}`);
		});

		it('should handle a dynamic route with a large number of paths without stack overflow', async () => {
			// This tests the same issue but for dynamic routes with many paths
			// Use 200,000 paths to reliably trigger stack overflow with spread operator
			const largePathCount = 200000;

			const mockGetStaticPaths = () => {
				const paths = [];
				for (let i = 0; i < largePathCount; i++) {
					paths.push({ params: { id: `item-${i}` } });
				}
				return paths;
			};

			const routes = [
				createMockRoute({
					pathname: undefined,
					route: '/items/[id]',
					mockGetStaticPaths,
				}),
			];

			const app = createMockApp({ routes });
			const staticPaths = new StaticPaths(app);

			// This should not throw "Maximum call stack size exceeded"
			const paths = await staticPaths.getAll();

			assert.equal(paths.length, largePathCount);
			assert.equal(paths[0].pathname, '/items/item-0');
			assert.equal(paths[largePathCount - 1].pathname, `/items/item-${largePathCount - 1}`);
		});

		it('should handle mixed static and dynamic routes with large counts', async () => {
			const staticCount = 50000;
			const dynamicCount = 50000;
			const routes = [];

			// Add static routes
			for (let i = 0; i < staticCount; i++) {
				routes.push(createMockRoute({ pathname: `/static-${i}` }));
			}

			// Add a dynamic route with many paths
			const mockGetStaticPaths = () => {
				const paths = [];
				for (let i = 0; i < dynamicCount; i++) {
					paths.push({ params: { slug: `dynamic-${i}` } });
				}
				return paths;
			};

			routes.push(
				createMockRoute({
					pathname: undefined,
					route: '/blog/[slug]',
					mockGetStaticPaths,
				}),
			);

			const app = createMockApp({ routes });
			const staticPaths = new StaticPaths(app);

			// This should not throw "Maximum call stack size exceeded"
			const paths = await staticPaths.getAll();

			assert.equal(paths.length, staticCount + dynamicCount);
		});
		it('collects cacheKey from getCacheKey() on static pages and endpoints', async () => {
			const routes = [
				createMockRoute({
					pathname: '/about',
					route: '/about',
					mockGetCacheKey: () => 'about-v1',
				}),
				createMockRoute({
					pathname: '/rss.xml',
					route: '/rss.xml',
					type: 'endpoint',
					mockGetCacheKey: async () => 42,
				}),
				createMockRoute({
					pathname: '/dynamic-opt-out.json',
					route: '/dynamic-opt-out.json',
					type: 'endpoint',
					mockGetCacheKey: () => undefined,
				}),
				createMockRoute({
					pathname: '/unkeyed',
					route: '/unkeyed',
				}),
				createMockRoute({
					pathname: '/_internal',
					route: '/_internal',
					origin: 'internal',
					mockGetCacheKey: () => 'ignored',
				}),
			];

			const app = createMockApp({ routes, incrementalBuild: true });
			const paths = await new StaticPaths(app).getAll();

			assert.deepEqual(
				paths.map((p) => ({ pathname: p.pathname, cacheKey: p.cacheKey })),
				[
					{ pathname: '/about', cacheKey: 'about-v1' },
					{ pathname: '/rss.xml', cacheKey: '42' },
					{ pathname: '/dynamic-opt-out.json', cacheKey: undefined },
					{ pathname: '/unkeyed', cacheKey: undefined },
					{ pathname: '/_internal', cacheKey: undefined },
				],
			);
		});

		it('does not load static routes or call getCacheKey() when incrementalBuild is disabled or omitted', async () => {
			let called = false;
			const routes = [
				createMockRoute({
					pathname: '/rss.xml',
					route: '/rss.xml',
					type: 'endpoint',
					mockGetCacheKey: () => {
						called = true;
						return 'v1';
					},
				}),
			];

			for (const incrementalBuild of [false, undefined]) {
				const app = createMockApp({ routes, incrementalBuild });
				const paths = await new StaticPaths(app).getAll();
				assert.equal(called, false);
				assert.equal(paths[0].cacheKey, undefined);
			}
		});
	});

	describe('getAllWithMetadata()', () => {
		it('returns the images recorded while computing the paths', async () => {
			uninstallRenderScope();
			ensureAsyncRenderScope();
			try {
				// Outside of `getAllWithMetadata()`, nothing collects the record.
				recordReferencedImage('/stale.png');
				const mockGetStaticPaths = () => {
					recordReferencedImage('/hero.png');
					return [{ params: { slug: 'post-1' } }];
				};
				const routes = [
					createMockRoute({ pathname: undefined, route: '/blog/[slug]', mockGetStaticPaths }),
				];
				const staticPaths = new StaticPaths(createMockApp({ routes }));

				const first = await staticPaths.getAllWithMetadata();
				assert.deepEqual(
					first.paths.map((p) => p.pathname),
					['/blog/post-1'],
				);
				assert.deepEqual(first.metadata, {
					staticImages: [],
					referencedImages: ['/hero.png'],
				});

				const second = await new StaticPaths(createMockApp({ routes: [] })).getAllWithMetadata();
				assert.deepEqual(second.metadata, { staticImages: [], referencedImages: [] });
			} finally {
				uninstallRenderScope();
			}
		});
	});
});
