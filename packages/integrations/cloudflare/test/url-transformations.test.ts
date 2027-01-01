import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AstroIntegrationLogger } from 'astro';
import { getUrlTransformations } from '../dist/utils/url-transformations.js';

type Config = Parameters<typeof getUrlTransformations>[0];

function convert({
	domains = [],
	remotePatterns = [],
	assetsPrefix,
}: {
	domains?: string[];
	remotePatterns?: Config['image']['remotePatterns'];
	assetsPrefix?: Config['build']['assetsPrefix'];
}) {
	const warnings: string[] = [];
	const result = getUrlTransformations(
		{ image: { domains, remotePatterns }, build: { assetsPrefix } } as Config,
		{ warn: (message: string) => warnings.push(message) } as unknown as AstroIntegrationLogger,
	);
	return { result, warnings };
}

describe('getUrlTransformations', () => {
	it('allows only the same zone without remote images', () => {
		assert.deepEqual(convert({}), { result: {}, warnings: [] });
	});

	it('converts domains and remote patterns', () => {
		assert.deepEqual(
			convert({
				domains: ['astro.build'],
				remotePatterns: [
					{ protocol: 'https', hostname: 'cms.example.com' },
					{ hostname: '**.cdn.example.com', pathname: '/images/**' },
					{ hostname: '*.example.net', pathname: '/a/*' },
					{ hostname: 'example.org', pathname: '/logo.png', port: '8443' },
					{ hostname: 'example.io', pathname: '/' },
					{ hostname: 'my_bucket.s3.example.com' },
				],
			}),
			{
				result: {
					allowedOrigins: [
						'astro.build',
						'cms.example.com',
						'*.cdn.example.com/images/',
						'*.example.net/a/',
						'example.org/logo.png',
						'example.io',
						'my_bucket.s3.example.com',
					],
				},
				warnings: [],
			},
		);
	});

	it('removes duplicates and origins that other origins allow', () => {
		assert.deepEqual(
			convert({
				domains: ['example.com', 'example.com', 'cdn.example.net'],
				remotePatterns: [
					{ hostname: 'example.com' },
					{ hostname: 'example.com', pathname: '/images/**' },
					{ hostname: '*.example.net' },
					{ hostname: 'example.net', pathname: '/a/*' },
				],
			}).result,
			{ allowedOrigins: ['example.com', '*.example.net'] },
		);
	});

	it('widens wildcards and paths to prefixes', () => {
		assert.deepEqual(
			convert({
				remotePatterns: [
					{ hostname: '*.example.com' },
					{ hostname: '**.example.net' },
					{ hostname: 'example.org', pathname: '/images' },
					{ hostname: 'example.io', pathname: '/a/*/b' },
					{ hostname: 'example.dev', pathname: '/100%25/x' },
				],
			}).result,
			{
				allowedOrigins: [
					'*.example.com',
					'*.example.net',
					'example.org/images',
					'example.io/a/',
					'example.dev/100',
				],
			},
		);
	});

	it('allows the hostnames of `build.assetsPrefix`', () => {
		assert.deepEqual(convert({ assetsPrefix: 'https://cdn.example.com/site' }).result, {
			allowedOrigins: ['cdn.example.com'],
		});
		assert.deepEqual(
			convert({
				assetsPrefix: { fallback: 'https://cdn.example.com', css: 'https://css.example.com' },
			}).result,
			{ allowedOrigins: ['cdn.example.com', 'css.example.com'] },
		);
		assert.deepEqual(convert({ assetsPrefix: '/assets' }).result, {});
	});

	it('allows any origin for patterns without a hostname', () => {
		for (const pattern of [{ protocol: 'https' }, {}]) {
			const { result, warnings } = convert({
				domains: ['example.com'],
				remotePatterns: [pattern, { hostname: '*.*.example.com' }],
			});
			assert.deepEqual(result, { allowedOrigins: ['*'] });
			assert.match(warnings.at(-1)!, /allow images from any origin/);
		}
	});

	it('ignores patterns Astro never matches or that allow no remote HTTP origins', () => {
		const { result, warnings } = convert({
			remotePatterns: [
				{ protocol: 'data' },
				{ protocol: 'ftp', hostname: 'example.com' },
				{ hostname: 'example.com', pathname: 'images/**' },
				{ hostname: '*.*.example.com' },
				{ hostname: 'cdn.*.example.com' },
			],
		});
		assert.deepEqual(result, {});
		assert.deepEqual(
			warnings.map((warning) => warning.split(': ')[1]),
			[
				'it allows no HTTP origins.',
				'it allows no HTTP origins.',
				'its `pathname` must start with "/".',
				'Astro only supports a leading `*.` or `**.` wildcard, so it never matches.',
				'Astro only supports a leading `*.` or `**.` wildcard, so it never matches.',
			],
		);
	});

	it('ignores hosts with a single label', () => {
		const { result, warnings } = convert({
			remotePatterns: [
				{ protocol: 'http', hostname: 'localhost', port: '1337' },
				{ protocol: 'https', hostname: 'cms.example.com' },
			],
		});
		assert.deepEqual(result, { allowedOrigins: ['cms.example.com'] });
		assert.deepEqual(warnings, [
			'Ignoring the `image.remotePatterns` entry for "localhost" for URL transformations: Cloudflare\'s allowed origins need at least two labels, such as `example.com`.',
		]);
	});

	it('keeps hosts with a single label in dev', () => {
		const warnings: string[] = [];
		const result = getUrlTransformations(
			{
				image: {
					domains: [],
					remotePatterns: [{ protocol: 'http', hostname: 'localhost', port: '1337' }],
				},
				build: {},
			} as unknown as Config,
			{ warn: (message: string) => warnings.push(message) } as unknown as AstroIntegrationLogger,
			{ dev: true },
		);
		assert.deepEqual(result, { allowedOrigins: ['localhost'] });
		assert.deepEqual(warnings, []);
	});

	it('ignores domains that Astro matches as exact hostnames', () => {
		const domains = ['*.example.com', 'https://example.com', 'example.com:8080', 'a,b.com', ''];
		const { result, warnings } = convert({ domains });
		assert.deepEqual(result, {});
		assert.equal(warnings.length, domains.length);
		for (const warning of warnings) {
			assert.match(warning, /Astro only matches it as an exact hostname\.$/);
		}
	});

	it('throws for more than 10 origins', () => {
		const domains = Array.from({ length: 11 }, (_, i) => `example${i}.com`);
		assert.throws(() => convert({ domains }), /allow 11 origins .* at most 10/);
	});
});
