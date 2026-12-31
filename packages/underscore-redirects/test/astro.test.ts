import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRedirectsFromAstroRoutes, getTrailingSlashPaths } from '../dist/index.js';
import type { AstroConfig, IntegrationResolvedRoute } from 'astro';

describe('Astro', () => {
	it('Creates a Redirects object from routes', () => {
		const routeToDynamicTargetMap = new Map<IntegrationResolvedRoute, string>(
			Array.from([
				[createIntegrationRoute('/'), './.adapter/dist/entry.mjs'],
				[createIntegrationRoute('/one'), './.adapter/dist/entry.mjs'],
			]),
		);

		const redirects = createRedirectsFromAstroRoutes({
			config: {
				build: { format: 'directory' },
			} as AstroConfig,
			routeToDynamicTargetMap,
			dir: new URL(import.meta.url),
			buildOutput: 'server',
			assets: new Map([
				['/', [new URL('./index.html', import.meta.url)]],
				['/one', [new URL('./one/index.html', import.meta.url)]],
			]),
		});

		assert.equal(redirects.definitions.length, 2);
	});

	it('Generates correct paths for root', () => {
		assert.deepEqual(getTrailingSlashPaths('/', 'ignore'), ['/']);
		assert.deepEqual(getTrailingSlashPaths('/', 'always'), ['/']);
		assert.deepEqual(getTrailingSlashPaths('/', 'never'), ['/']);
	});

	it('Generates correct paths for trailingslash ignore', () => {
		assert.deepEqual(getTrailingSlashPaths('/path', 'ignore'), ['/path', '/path/']);
		assert.deepEqual(getTrailingSlashPaths('/path/', 'ignore'), ['/path', '/path/']);
	});

	it('Generates correct paths for trailingslash always', () => {
		assert.deepEqual(getTrailingSlashPaths('/path', 'always'), ['/path/']);
		assert.deepEqual(getTrailingSlashPaths('/path/', 'always'), ['/path/']);
	});

	it('Generates correct paths for trailingslash never', () => {
		assert.deepEqual(getTrailingSlashPaths('/path', 'never'), ['/path']);
		assert.deepEqual(getTrailingSlashPaths('/path/', 'never'), ['/path']);
	});
	it('Dynamic redirect honours configured status', () => {
		const route = {
			pattern: '/old/[id]',
			pathname: undefined,
			segments: [
				[{ content: 'old', dynamic: false, spread: false }],
				[{ content: 'id', dynamic: true, spread: false }],
			],
			type: 'redirect',
			redirect: { destination: '/new/:id', status: 302 },
			redirectRoute: {
				pattern: '/new/[id]',
				segments: [
					[{ content: 'new', dynamic: false, spread: false }],
					[{ content: 'id', dynamic: true, spread: false }],
				],
			},
			entrypoint: '/old/[id]',
			isPrerendered: true,
			origin: 'internal',
		} as unknown as IntegrationResolvedRoute;

		const redirects = createRedirectsFromAstroRoutes({
			config: {
				build: { format: 'directory' },
				trailingSlash: 'never',
			} as AstroConfig,
			routeToDynamicTargetMap: new Map([[route, '']]),
			dir: new URL(import.meta.url),
			buildOutput: 'server',
			assets: new Map([['/old/[id]', [new URL('./old/index.html', import.meta.url)]]]),
		});

		assert.equal(redirects.definitions[0].status, 302);
	});

	it('Dynamic redirect defaults to 301 when redirect is a string', () => {
		const route = {
			pattern: '/old/[id]',
			pathname: undefined,
			segments: [
				[{ content: 'old', dynamic: false, spread: false }],
				[{ content: 'id', dynamic: true, spread: false }],
			],
			type: 'redirect',
			redirect: '/new/:id',
			redirectRoute: {
				pattern: '/new/[id]',
				segments: [
					[{ content: 'new', dynamic: false, spread: false }],
					[{ content: 'id', dynamic: true, spread: false }],
				],
			},
			entrypoint: '/old/[id]',
			isPrerendered: true,
			origin: 'internal',
		} as unknown as IntegrationResolvedRoute;

		const redirects = createRedirectsFromAstroRoutes({
			config: {
				build: { format: 'directory' },
				trailingSlash: 'never',
			} as AstroConfig,
			routeToDynamicTargetMap: new Map([[route, '']]),
			dir: new URL(import.meta.url),
			buildOutput: 'server',
			assets: new Map([['/old/[id]', [new URL('./old/index.html', import.meta.url)]]]),
		});

		assert.equal(redirects.definitions[0].status, 301);
	});

	it('Dynamic redirect targets the destination page', () => {
		const segment = (content: string, dynamic: boolean, spread: boolean) => [
			{ content, dynamic, spread },
		];
		const route = {
			pattern: '/old/[...path]',
			pathname: undefined,
			segments: [segment('old', false, false), segment('path', true, true)],
			type: 'redirect',
			redirect: '/new/[...path]',
			redirectRoute: {
				pattern: '/new/[...path]',
				segments: [segment('new', false, false), segment('path', true, true)],
			},
			entrypoint: '/old/[...path]',
			isPrerendered: true,
			origin: 'internal',
		} as unknown as IntegrationResolvedRoute;

		const redirects = createRedirectsFromAstroRoutes({
			config: {
				build: { format: 'directory' },
			} as AstroConfig,
			routeToDynamicTargetMap: new Map([[route, '']]),
			dir: new URL(import.meta.url),
			buildOutput: 'static',
			assets: new Map([['/old/[...path]', [new URL('./old/index.html', import.meta.url)]]]),
		});

		assert.equal(redirects.definitions[0].input, '/old/*');
		assert.equal(redirects.definitions[0].target, '/new/:splat');
	});

	it('Dynamic redirect to an external URL targets that URL', () => {
		for (const redirect of [
			'https://example.org/[slug]',
			{ status: 302, destination: 'https://example.org/[slug]' },
		]) {
			const route = {
				pattern: '/ext/[slug]',
				pathname: undefined,
				segments: [
					[{ content: 'ext', dynamic: false, spread: false }],
					[{ content: 'slug', dynamic: true, spread: false }],
				],
				type: 'redirect',
				redirect,
				redirectRoute: undefined,
				entrypoint: '/ext/[slug]',
				isPrerendered: true,
				origin: 'internal',
			} as unknown as IntegrationResolvedRoute;

			const redirects = createRedirectsFromAstroRoutes({
				config: {
					build: { format: 'directory' },
				} as AstroConfig,
				routeToDynamicTargetMap: new Map([[route, '']]),
				dir: new URL(import.meta.url),
				buildOutput: 'static',
				assets: new Map([['/ext/[slug]', []]]),
			});

			assert.equal(redirects.definitions[0].input, '/ext/:slug');
			assert.equal(redirects.definitions[0].target, 'https://example.org/:slug');
		}
	});

	it('Dynamic redirect to an external URL substitutes a spread param as a splat', () => {
		const route = {
			pattern: '/docs/[...path]',
			pathname: undefined,
			segments: [
				[{ content: 'docs', dynamic: false, spread: false }],
				[{ content: '...path', dynamic: true, spread: true }],
			],
			type: 'redirect',
			redirect: 'https://example.org/docs/[...path]',
			redirectRoute: undefined,
			entrypoint: '/docs/[...path]',
			isPrerendered: true,
			origin: 'internal',
		} as unknown as IntegrationResolvedRoute;

		const redirects = createRedirectsFromAstroRoutes({
			config: {
				build: { format: 'directory' },
			} as AstroConfig,
			routeToDynamicTargetMap: new Map([[route, '']]),
			dir: new URL(import.meta.url),
			buildOutput: 'static',
			assets: new Map([['/docs/[...path]', []]]),
		});

		assert.equal(redirects.definitions[0].input, '/docs/*');
		assert.equal(redirects.definitions[0].target, 'https://example.org/docs/:splat');
	});

	it('Dynamic redirect to an external URL leaves params in the host unfilled', () => {
		const route = {
			pattern: '/t/[team]',
			pathname: undefined,
			segments: [
				[{ content: 't', dynamic: false, spread: false }],
				[{ content: 'team', dynamic: true, spread: false }],
			],
			type: 'redirect',
			redirect: 'https://[team].example.org/[team]',
			redirectRoute: undefined,
			entrypoint: '/t/[team]',
			isPrerendered: true,
			origin: 'internal',
		} as unknown as IntegrationResolvedRoute;

		const redirects = createRedirectsFromAstroRoutes({
			config: {
				build: { format: 'directory' },
			} as AstroConfig,
			routeToDynamicTargetMap: new Map([[route, '']]),
			dir: new URL(import.meta.url),
			buildOutput: 'static',
			assets: new Map([['/t/[team]', []]]),
		});

		assert.equal(redirects.definitions[0].target, 'https://[team].example.org/:team');
	});

	it('Dynamic redirect without a destination route fills params into the whole path', () => {
		const route = {
			pattern: '/old/[slug]',
			pathname: undefined,
			segments: [
				[{ content: 'old', dynamic: false, spread: false }],
				[{ content: 'slug', dynamic: true, spread: false }],
			],
			type: 'redirect',
			redirect: '/[slug]',
			redirectRoute: undefined,
			entrypoint: '/old/[slug]',
			isPrerendered: false,
			origin: 'internal',
		} as unknown as IntegrationResolvedRoute;

		const redirects = createRedirectsFromAstroRoutes({
			config: {
				build: { format: 'directory' },
			} as AstroConfig,
			routeToDynamicTargetMap: new Map([[route, '']]),
			dir: new URL(import.meta.url),
			buildOutput: 'server',
			assets: new Map([['/old/[slug]', []]]),
		});

		assert.equal(redirects.definitions[0].target, '/:slug');
	});

	it('Dynamic redirect to an external URL substitutes every occurrence of a param', () => {
		const route = {
			pattern: '/ext/[slug]',
			pathname: undefined,
			segments: [
				[{ content: 'ext', dynamic: false, spread: false }],
				[{ content: 'slug', dynamic: true, spread: false }],
			],
			type: 'redirect',
			redirect: 'https://example.org/[slug]?ref=[slug]',
			redirectRoute: undefined,
			entrypoint: '/ext/[slug]',
			isPrerendered: false,
			origin: 'internal',
		} as unknown as IntegrationResolvedRoute;

		const redirects = createRedirectsFromAstroRoutes({
			config: {
				build: { format: 'directory' },
			} as AstroConfig,
			routeToDynamicTargetMap: new Map([[route, '']]),
			dir: new URL(import.meta.url),
			buildOutput: 'server',
			assets: new Map([['/ext/[slug]', []]]),
		});

		assert.equal(redirects.definitions[0].target, 'https://example.org/:slug?ref=:slug');
	});
});

function createIntegrationRoute(pattern: string, pathname = pattern): IntegrationResolvedRoute {
	const route: Partial<IntegrationResolvedRoute> = {
		pattern,
		pathname,
		segments: [],
	};
	return route as IntegrationResolvedRoute;
}
