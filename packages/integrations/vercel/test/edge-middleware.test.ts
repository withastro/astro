import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { before, describe, it } from 'node:test';
import { type Fixture, loadFixture, getVercelConfig } from './test-utils.ts';

describe('Vercel edge middleware', () => {
	let build: Fixture;
	before(async () => {
		build = await loadFixture({
			root: './fixtures/middleware-with-edge-file/',
		});
		await build.build({});
	});

	it('an edge function is created', { timeout: 30000 }, async () => {
		const contents = await build.readFile(
			'../.vercel/output/functions/_middleware.func/.vc-config.json',
		);
		const contentsJSON = JSON.parse(contents);
		assert.equal(contentsJSON.runtime, 'edge');
		assert.equal(contentsJSON.entrypoint, 'middleware.mjs');
	});

	it('deployment config points to the middleware edge function', { timeout: 30000 }, async () => {
		const { routes } = await getVercelConfig(build);
		assert.equal(
			routes.some((route) => route.dest === '_middleware'),
			true,
		);
	});

	it('edge sets Set-Cookie headers', { timeout: 30000 }, async () => {
		const entry = new URL(
			'../.vercel/output/functions/_middleware.func/middleware.mjs',
			build.config.outDir,
		);
		const module = await import(entry.href);
		const request = new Request('http://example.com/foo');
		const response = await module.default(request, {});
		assert.equal(response.headers.get('set-cookie'), 'foo=bar');
		assert.ok((await response.text()).length, 'Body is included');
	});

	it('edge middleware forwards HTTP method, body, and edge handler locals', {
		timeout: 30000,
	}, async () => {
		const entry = new URL(
			'../.vercel/output/functions/_middleware.func/middleware.mjs',
			build.config.outDir,
		);
		const module = await import(entry.href);

		const originalFetch = globalThis.fetch;
		let captured: RequestInit | undefined;
		globalThis.fetch = async (_url, opts) => {
			captured = opts;
			return new Response('ok', { status: 200 });
		};
		try {
			const request = new Request('http://example.com/api/test', {
				method: 'POST',
				body: '{"data":"test"}',
				headers: { 'Content-Type': 'application/json' },
			});
			await module.default(request, {});
			assert.ok(captured, 'fetch was called');
			assert.equal(captured.method, 'POST', 'forwards the HTTP method');
			assert.ok(captured.body, 'forwards the request body');
			assert.deepEqual(JSON.parse(new Headers(captured.headers).get('x-astro-locals')!), {
				title: 'Hello world',
			});
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	it('edge middleware returns redirects from the rendered route unchanged', {
		timeout: 30000,
	}, async () => {
		const entry = new URL(
			'../.vercel/output/functions/_middleware.func/middleware.mjs',
			build.config.outDir,
		);
		const module = await import(entry.href);

		const requestedPaths: string[] = [];
		const server = http.createServer((req, res) => {
			requestedPaths.push(req.url!);
			if (req.url!.startsWith('/_render?')) {
				res.writeHead(302, { Location: '/target' });
				res.end();
				return;
			}
			res.end('redirect target');
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		try {
			const { port } = server.address() as AddressInfo;
			const response = await module.default(new Request(`http://127.0.0.1:${port}/foo`), {});
			assert.equal(response.status, 302);
			assert.equal(response.headers.get('location'), '/target');
			assert.equal(requestedPaths.length, 1);
			const forwarded = new URL(requestedPaths[0], 'http://127.0.0.1');
			assert.equal(forwarded.pathname, '/_render');
			assert.equal(forwarded.searchParams.get('x_astro_path'), '/foo');
		} finally {
			server.close();
		}
	});

	it('forwards empty locals without an edge handler file', {
		timeout: 30000,
	}, async (t) => {
		const fixture = await loadFixture({
			root: './fixtures/middleware-without-edge-file/',
		});
		await fixture.build({});
		const entry = new URL(
			'../.vercel/output/functions/_middleware.func/middleware.mjs',
			fixture.config.outDir,
		);
		const middleware = await import(entry.href);
		const forwarded = t.mock.method(globalThis, 'fetch', async () => new Response('ok'));
		await middleware.default(new Request('http://example.com/foo'), {});
		assert.equal(forwarded.mock.callCount(), 1);
		const headers = new Headers(forwarded.mock.calls[0].arguments[1]?.headers);
		assert.deepEqual(JSON.parse(headers.get('x-astro-locals')!), {});
	});

	it('edge middleware builds when using a dynamic import', {
		timeout: 30000,
	}, async (t) => {
		const fixture = await loadFixture({
			root: './fixtures/edge-middleware-using-dynamic-import/',
		});
		await assert.doesNotReject(fixture.build({}));
		const entry = new URL(
			'../.vercel/output/functions/_middleware.func/middleware.mjs',
			fixture.config.outDir,
		);
		const middleware = await import(entry.href);
		const forwarded = t.mock.method(globalThis, 'fetch', async () => new Response('ok'));
		await middleware.default(new Request('http://example.com/foo'), {});
		assert.equal(forwarded.mock.callCount(), 1);
		const headers = new Headers(forwarded.mock.calls[0].arguments[1]?.headers);
		assert.deepEqual(JSON.parse(headers.get('x-astro-locals')!), {});
	});
});
