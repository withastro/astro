import * as assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { type Fixture, loadFixture } from '../test-utils.ts';

describe('SSR - Dynamic redirects to external URLs', { timeout: 120000 }, () => {
	let fixture: Fixture;

	before(async () => {
		fixture = await loadFixture({
			root: new URL('./fixtures/redirects/', import.meta.url),
			output: 'server',
			redirects: {
				'/ext/[slug]': 'https://example.org/[slug]',
				'/docs/[...path]': { status: 302, destination: 'https://example.org/docs/[...path]' },
			},
		});
		await fixture.build();
	});

	it('writes the external URL with host placeholders to the redirects file', async () => {
		const redirects = (await fixture.readFile('./_redirects'))
			.split('\n')
			.map((line) => line.split(/\s+/));
		assert.ok(
			redirects.some((line) => line.join(' ') === '/ext/:slug https://example.org/:slug 301'),
		);
		assert.ok(
			redirects.some((line) => line.join(' ') === '/docs/* https://example.org/docs/:splat 302'),
		);
	});

	it('fills params into the external URL when the function answers the redirect', async () => {
		const entryURL = new URL(
			'./fixtures/redirects/.netlify/v1/functions/ssr/ssr.mjs',
			import.meta.url,
		);
		const { default: handler } = await import(entryURL.href);
		const resp = await handler(new Request('http://example.com/ext/hello'), {});
		assert.equal(resp.status, 301);
		assert.equal(resp.headers.get('location'), 'https://example.org/hello');
	});
});
