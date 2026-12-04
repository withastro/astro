import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import type { ComponentInstance } from '../../../dist/types/astro.js';
import { getProps } from '../../../dist/core/render/index.js';
import {
	RouteCache,
	callGetStaticPaths,
	findPathItemByKey,
} from '../../../dist/core/render/route-cache.js';
import { stringifyParams } from '../../../dist/core/routing/params.js';
import { SpyLogger } from '../test-utils.ts';
import { dynamicPart, makeRoute, staticPart } from './test-helpers.ts';

function mod(overrides: Partial<ComponentInstance>): ComponentInstance {
	return overrides as ComponentInstance;
}

describe('getStaticPaths caching behavior', () => {
	let routeCache: RouteCache;
	let logger: SpyLogger;
	let callCount: number;

	beforeEach(() => {
		logger = new SpyLogger();
		routeCache = new RouteCache(logger, 'production');
		callCount = 0;
	});

	it('only calls getStaticPaths once and caches the result', async () => {
		const route = makeRoute({
			segments: [[dynamicPart('param')]],
			trailingSlash: 'never',
			route: '/[param]',
			pathname: undefined,
			type: 'page',
			prerender: true,
		});

		const testMod = mod({
			getStaticPaths: async () => {
				callCount++;
				return [{ params: { param: 'a' } }, { params: { param: 'b' } }, { params: { param: 'c' } }];
			},
		});

		// First call should execute getStaticPaths
		const result1 = await callGetStaticPaths({
			mod: testMod,
			route,
			routeCache,
			ssr: false,
			base: '/',
			trailingSlash: 'never',
		});

		assert.equal(callCount, 1, 'getStaticPaths should be called once');
		assert.equal(result1.length, 3, 'should return all paths');

		// Second call should use cache
		const result2 = await callGetStaticPaths({
			mod: testMod,
			route,
			routeCache,
			ssr: false,
			base: '/',
			trailingSlash: 'never',
		});

		assert.equal(callCount, 1, 'getStaticPaths should not be called again');
		assert.equal(result2.length, 3, 'should return cached paths');
		assert.deepEqual(result1, result2, 'cached result should match original');

		// Third call should also use cache
		const result3 = await callGetStaticPaths({
			mod: testMod,
			route,
			routeCache,
			ssr: false,
			base: '/',
			trailingSlash: 'never',
		});

		assert.equal(callCount, 1, 'getStaticPaths should still not be called');
		assert.equal(result3.length, 3, 'should return cached paths');
	});

	it('clears cache when clearAll is called', async () => {
		const route = makeRoute({
			segments: [[dynamicPart('test')]],
			trailingSlash: 'never',
			route: '/[test]',
			pathname: undefined,
			type: 'page',
			prerender: true,
		});

		const testMod = mod({
			getStaticPaths: async () => {
				callCount++;
				return [{ params: { test: 'value' } }];
			},
		});

		// First call
		await callGetStaticPaths({
			mod: testMod,
			route,
			routeCache,
			ssr: false,
			base: '/',
			trailingSlash: 'never',
		});

		assert.equal(callCount, 1, 'getStaticPaths called once');

		// Clear cache
		routeCache.clearAll();

		// Second call after clearing should call getStaticPaths again
		await callGetStaticPaths({
			mod: testMod,
			route,
			routeCache,
			ssr: false,
			base: '/',
			trailingSlash: 'never',
		});

		assert.equal(callCount, 2, 'getStaticPaths called again after cache clear');
	});

	it('re-calls getStaticPaths when module identity changes (HMR)', async () => {
		const route = makeRoute({
			segments: [[dynamicPart('slug')]],
			trailingSlash: 'never',
			route: '/[slug]',
			pathname: undefined,
			type: 'page',
			prerender: true,
		});

		const oldMod = mod({
			getStaticPaths: async () => {
				callCount++;
				return [{ params: { slug: 'one' }, props: { title: 'old' } }];
			},
		});

		// First call with original module
		const result1 = await callGetStaticPaths({
			mod: oldMod,
			route,
			routeCache,
			ssr: false,
			base: '/',
			trailingSlash: 'never',
		});

		assert.equal(callCount, 1);
		assert.equal(result1.length, 1);

		// Same module should hit cache
		const _result2 = await callGetStaticPaths({
			mod: oldMod,
			route,
			routeCache,
			ssr: false,
			base: '/',
			trailingSlash: 'never',
		});

		assert.equal(callCount, 1, 'same module should use cache');

		// Simulate HMR: a new module object with updated getStaticPaths
		const newMod = mod({
			getStaticPaths: async () => {
				callCount++;
				return [{ params: { slug: 'one' }, props: { title: 'new' } }];
			},
		});

		const result3 = await callGetStaticPaths({
			mod: newMod,
			route,
			routeCache,
			ssr: false,
			base: '/',
			trailingSlash: 'never',
		});

		assert.equal(callCount, 2, 'new module should bypass cache');
		assert.equal(result3.keyed.get('/one')?.props?.title, 'new');
	});

	it('does not log "route cache overwritten" on repeated SSR requests for the same module', async () => {
		const spyLogger = new SpyLogger();
		const ssrCache = new RouteCache(spyLogger, 'production');

		const route = makeRoute({
			segments: [[dynamicPart('slug')]],
			trailingSlash: 'never',
			route: '/[slug]',
			pathname: undefined,
			type: 'page',
			prerender: false,
		});

		const testMod = mod({});
		const opts = {
			mod: testMod,
			route,
			routeCache: ssrCache,
			ssr: true,
			base: '/' as const,
			trailingSlash: 'never' as const,
		};

		await callGetStaticPaths(opts);
		await callGetStaticPaths(opts);
		await callGetStaticPaths(opts);

		const overwriteWarnings = spyLogger.logs.filter((l) =>
			l.message.includes('route cache overwritten'),
		);
		assert.equal(
			overwriteWarnings.length,
			0,
			'SSR should not log "route cache overwritten" on repeated calls',
		);
	});

	it('calls getStaticPaths once when a partial cache entry misses the requested paths', async () => {
		const route = makeRoute({
			segments: [[dynamicPart('param')]],
			trailingSlash: 'never',
			route: '/[param]',
			pathname: undefined,
			type: 'page',
			prerender: true,
		});
		const testMod = mod({
			getStaticPaths: async () => {
				callCount++;
				return [
					{ params: { param: 'a' }, props: { name: 'a' } },
					{ params: { param: 'b' }, props: { name: 'b' } },
					{ params: { param: 'c' }, props: { name: 'c' } },
				];
			},
		});
		const item = { params: { param: 'a' }, props: { name: 'a' } };
		routeCache.set(route, {
			mod: testMod,
			staticPaths: Object.assign([item], {
				keyed: new Map([[stringifyParams(item.params, route, 'never'), item]]),
			}),
			partial: true,
		});
		const options = {
			mod: testMod,
			routeData: route,
			routeCache,
			logger,
			serverLike: false,
			base: '/',
			trailingSlash: 'never' as const,
		};

		assert.deepEqual(await getProps({ ...options, pathname: '/a' }), { name: 'a' });
		assert.equal(callCount, 0);

		const [b, c] = await Promise.all([
			getProps({ ...options, pathname: '/b' }),
			getProps({ ...options, pathname: '/c' }),
		]);
		assert.deepEqual(b, { name: 'b' });
		assert.deepEqual(c, { name: 'c' });
		assert.equal(callCount, 1);
		assert.equal(routeCache.get(route)?.partial, undefined);
		assert.equal(
			logger.logs.filter((log) => log.message.includes('route cache overwritten')).length,
			0,
		);
	});

	it('resolves paths even when routes share getStaticPaths array', async () => {
		const shared = [{ params: { id: 'a' } }, { params: { id: 'b' } }];
		const getStaticPaths = async () => shared;
		const indexRoute = makeRoute({
			segments: [[dynamicPart('id')]],
			trailingSlash: 'never',
			route: '/[id]',
			pathname: undefined,
			prerender: true,
		});
		const nestedRoute = makeRoute({
			segments: [[dynamicPart('id')], [staticPart('nested')]],
			trailingSlash: 'never',
			route: '/[id]/nested',
			pathname: undefined,
			prerender: true,
		});
		const options = { routeCache, ssr: false, base: '/', trailingSlash: 'never' as const };

		const indexPaths = await callGetStaticPaths({
			...options,
			mod: mod({ getStaticPaths }),
			route: indexRoute,
		});
		const nestedPaths = await callGetStaticPaths({
			...options,
			mod: mod({ getStaticPaths }),
			route: nestedRoute,
		});

		assert.equal(
			findPathItemByKey(indexPaths, { id: 'a' }, indexRoute, logger, 'never'),
			shared[0],
		);
		assert.equal(
			findPathItemByKey(nestedPaths, { id: 'a' }, nestedRoute, logger, 'never'),
			shared[0],
		);
		assert.equal('keyed' in shared, false);
	});
});

describe('getProps with reserved characters in params', () => {
	const route = makeRoute({
		segments: [[dynamicPart('slug')]],
		trailingSlash: 'ignore',
		route: '/[slug]',
		pathname: undefined,
		type: 'page',
		prerender: true,
	});
	const testMod = mod({
		getStaticPaths: async () => [
			{ params: { slug: 'c++' }, props: { name: 'plus' } },
			{ params: { slug: 'x%2By' }, props: { name: 'literal' } },
		],
	});

	function props(pathname: string) {
		const logger = new SpyLogger();
		return getProps({
			mod: testMod,
			routeData: route,
			routeCache: new RouteCache(logger, 'development'),
			logger,
			serverLike: false,
			base: '/',
			trailingSlash: 'ignore',
			pathname,
		});
	}

	it('matches a param requested with encodeURIComponent', async () => {
		assert.deepEqual(await props('/c%2B%2B'), { name: 'plus' });
	});

	it('matches a param that literally contains an escape', async () => {
		assert.deepEqual(await props('/x%2By'), { name: 'literal' });
	});
});
