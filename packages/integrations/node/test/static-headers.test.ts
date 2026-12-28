import * as assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { after, before, describe, it } from 'node:test';
import nodejs from '../dist/index.js';
import { type Fixture, loadFixture, waitServerListen, type AdapterServer } from './test-utils.ts';

/**
 * Sends a raw HTTP request with a hand-written Host header and resolves with
 * the status line. `fetch` rewrites the Host header, so a socket is the only
 * way to exercise a client-supplied host with a malformed port.
 */
function requestWithHost(host: string, port: number, hostHeader: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const socket = net.connect(port, host, () => {
			socket.write(`GET / HTTP/1.1\r\nHost: ${hostHeader}\r\nConnection: close\r\n\r\n`);
		});
		let body = '';
		socket.setEncoding('utf8');
		socket.on('data', (chunk) => (body += chunk));
		socket.on('end', () => resolve(body.split('\r\n')[0] ?? ''));
		socket.on('error', reject);
	});
}

/**
 * Sends a request with the given method and resolves with the status code.
 * `fetch` refuses methods the Fetch standard forbids (such as `TRACE`), so
 * `node:http` is used instead.
 */
function requestWithMethod(
	host: string,
	port: number,
	method: string,
	path: string,
): Promise<number> {
	return new Promise((resolve, reject) => {
		const req = http.request({ host, port, method, path, agent: false }, (res) => {
			res.resume();
			res.on('end', () => resolve(res.statusCode ?? 0));
		});
		req.setTimeout(5000, () => req.destroy(new Error(`${method} ${path} got no response`)));
		req.on('error', reject);
		req.end();
	});
}

describe('Static headers', () => {
	let fixture: Fixture;
	let server: AdapterServer;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/static-headers/',
			outDir: './dist/root-base',
			output: 'server',
			adapter: nodejs({ mode: 'standalone', staticHeaders: true }),
		});
		await fixture.build();
		const { startServer } = await fixture.loadAdapterEntryModule();
		process.env.PORT = '4322';
		const res = startServer();
		server = res.server;
		await waitServerListen(server.server);
	});

	after(async () => {
		await server.stop();
		// await fixture.clean();
	});

	it('CSP headers are added to the request', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/`);
		const cps = res.headers.get('Content-Security-Policy')!;
		assert.ok(
			cps.includes('script-src'),
			'should contain script-src directive due to server island',
		);
	});

	it('CSP headers are added to dynamic orute', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/one`);
		const cps = res.headers.get('Content-Security-Policy')!;
		assert.ok(
			cps.includes('script-src'),
			'should contain script-src directive due to server island',
		);
	});

	it('CSP headers are matched to the exact page, not a page whose path contains it', async () => {
		const cspFor = async (path: string) =>
			(await fetch(`http://${server.host}:${server.port}${path}`)).headers.get(
				'Content-Security-Policy',
			) ?? '';

		const index = await cspFor('/');
		assert.ok(!index.includes('example.com'), `/ received another page's CSP: ${index}`);

		const blog = await cspFor('/blog');
		assert.ok(blog.includes('https://blog.example.com'), `/blog CSP: ${blog}`);
		assert.ok(!blog.includes('https://blog-post.example.com'), `/blog CSP: ${blog}`);

		const post = await cspFor('/blog/post');
		assert.ok(post.includes('https://blog-post.example.com'), `/blog/post CSP: ${post}`);
	});

	it('CSP headers are added to a page requested with a trailing slash', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/blog/post/`);
		const csp = res.headers.get('Content-Security-Policy') ?? '';
		assert.ok(csp.includes('https://blog-post.example.com'), `/blog/post/ CSP: ${csp}`);
	});

	it('CSP headers are added to a page requested by its .html output file', async () => {
		const cspFor = async (path: string) =>
			(await fetch(`http://${server.host}:${server.port}${path}`)).headers.get(
				'Content-Security-Policy',
			);

		const index = await cspFor('/index.html');
		assert.ok(index, '/index.html must have a CSP header');
		assert.equal(index, await cspFor('/'));

		const blog = await cspFor('/blog/index.html');
		assert.ok(blog?.includes('https://blog.example.com'), `/blog/index.html CSP: ${blog}`);
		assert.equal(blog, await cspFor('/blog'));
	});

	it('CSP headers of the 404 page are added to a request for an unknown path', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/does-not-exist/page`);
		assert.equal(res.status, 404);
		const csp = res.headers.get('Content-Security-Policy') ?? '';
		assert.ok(csp.includes('https://not-found.example.com'), `404 CSP: ${csp}`);
	});

	it('CSP headers of the 404 page are added to an unbuilt path of a prerendered dynamic route', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/four`);
		assert.equal(res.status, 404);
		const csp = res.headers.get('Content-Security-Policy') ?? '';
		assert.ok(csp.includes('https://not-found.example.com'), `404 CSP: ${csp}`);
	});

	it('CSP headers of the 404 page are not added to on-demand routes', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/echo`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: 'message=hello',
		});
		assert.equal(res.status, 200);
		const csp = res.headers.get('Content-Security-Policy') ?? '';
		assert.ok(!csp.includes('https://not-found.example.com'), `/echo CSP: ${csp}`);
	});

	it('CSP headers of the 404 page are not added to an on-demand route that renders an unbuilt prerendered path', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/fallback/two`);
		assert.equal(res.status, 200);
		assert.equal(await res.text(), 'rest=two');
		const csp = res.headers.get('Content-Security-Policy') ?? '';
		assert.ok(!csp.includes('https://not-found.example.com'), `/fallback/two CSP: ${csp}`);
	});

	it('CSP headers of the 404 page are added when an on-demand route responds with 404', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/missing`);
		assert.equal(res.status, 404);
		const csp = res.headers.get('Content-Security-Policy') ?? '';
		assert.ok(csp.includes('https://not-found.example.com'), `/missing CSP: ${csp}`);
	});

	it('CSP headers of the 500 page are added when an on-demand route throws', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/boom`);
		assert.equal(res.status, 500);
		const csp = res.headers.get('Content-Security-Policy') ?? '';
		assert.ok(csp.includes('https://server-error.example.com'), `/boom CSP: ${csp}`);
	});

	it('passes the request body through to on-demand routes', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/echo`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			body: 'message=hello',
		});
		assert.equal(res.status, 200);
		assert.equal(await res.text(), 'message=hello');
	});

	it('survives a request with a malformed port in the Host header', async () => {
		// A malformed port makes the URL unparseable while the static handler
		// builds a Request to look up per-route headers. The request must not
		// take the process down; a follow-up request must still be served.
		await requestWithHost(server.host ?? '127.0.0.1', server.port, 'example.com:65536');
		const res = await fetch(`http://${server.host}:${server.port}/`);
		assert.equal(res.status, 200);
	});

	it('survives a request with a method that Request does not support', async () => {
		// `new Request()` throws for `TRACE`. The static handler builds a Request
		// to look up per-route headers, and the throw must not take the process
		// down; a follow-up request must still be served.
		const host = server.host ?? '127.0.0.1';
		for (const path of ['/', '/does-not-exist', '/echo']) {
			const status = await requestWithMethod(host, server.port, 'TRACE', path);
			assert.ok(status > 0, `TRACE ${path} should get a response`);
		}
		const res = await fetch(`http://${server.host}:${server.port}/`);
		assert.equal(res.status, 200);
	});
});

describe('Static headers listener cleanup', () => {
	let fixture: Fixture;
	let server: AdapterServer;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/static-headers/',
			outDir: './dist/listener-cleanup',
			output: 'server',
			adapter: nodejs({ mode: 'standalone', staticHeaders: true }),
		});
		await fixture.build();
		const { startServer } = await fixture.loadAdapterEntryModule();
		process.env.PORT = '4324';
		const res = startServer();
		server = res.server;
		await waitServerListen(server.server);
	});

	after(async () => {
		await server.stop();
	});

	it('does not leak socket close listeners on keep-alive connections', async () => {
		const http = await import('node:http');
		const agent = new http.Agent({ keepAlive: true });

		let warningEmitted = false;
		const onWarning = (warning: Error) => {
			if (warning.name === 'MaxListenersExceededWarning') {
				warningEmitted = true;
			}
		};
		process.on('warning', onWarning);

		try {
			for (let i = 0; i < 30; i++) {
				const res = await fetch(`http://${server.host}:${server.port}/`, {
					// @ts-expect-error Node fetch doesn't type `agent`
					agent,
					headers: { Connection: 'keep-alive' },
				});
				await res.text();
			}
		} finally {
			process.off('warning', onWarning);
			agent.destroy();
		}

		assert.equal(warningEmitted, false, 'MaxListenersExceededWarning should not be emitted');
	});
});

describe('Static headers with non-root base', () => {
	let fixture: Fixture;
	let server: AdapterServer;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/static-headers/',
			outDir: './dist/non-root-base',
			base: '/docs',
			output: 'server',
			adapter: nodejs({ mode: 'standalone', staticHeaders: true }),
		});
		await fixture.build();
		const { startServer } = await fixture.loadAdapterEntryModule();
		process.env.PORT = '4323';
		const res = startServer();
		server = res.server;
		await waitServerListen(server.server);
	});

	after(async () => {
		await server.stop();
	});

	it('CSP headers are added to the index route under the base path', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/docs/`);
		const csp = res.headers.get('Content-Security-Policy');
		assert.ok(csp, 'Content-Security-Policy header must be present for the index route');
		assert.ok(
			csp.includes('script-src'),
			'should contain script-src directive due to server island',
		);
	});

	it('CSP headers are added to a dynamic route under the base path', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/docs/one`);
		const csp = res.headers.get('Content-Security-Policy');
		assert.ok(csp, 'Content-Security-Policy header must be present for dynamic routes');
		assert.ok(
			csp.includes('script-src'),
			'should contain script-src directive due to server island',
		);
	});
});

describe("Static headers with trailingSlash: 'always'", () => {
	let fixture: Fixture;
	let server: AdapterServer;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/static-headers/',
			outDir: './dist/trailing-slash-always',
			trailingSlash: 'always',
			output: 'server',
			adapter: nodejs({ mode: 'standalone', staticHeaders: true }),
		});
		await fixture.build();
		const { startServer } = await fixture.loadAdapterEntryModule();
		process.env.PORT = '4325';
		const res = startServer();
		server = res.server;
		await waitServerListen(server.server);
	});

	after(async () => {
		await server.stop();
	});

	it('CSP headers are added to a dynamic route', async () => {
		const res = await fetch(`http://${server.host}:${server.port}/one/`);
		const csp = res.headers.get('Content-Security-Policy');
		assert.ok(csp, 'Content-Security-Policy header must be present for dynamic routes');
		assert.ok(
			csp.includes('script-src'),
			'should contain script-src directive due to server island',
		);
	});

	it('CSP headers are matched to the exact page', async () => {
		const cspFor = async (path: string) =>
			(await fetch(`http://${server.host}:${server.port}${path}`)).headers.get(
				'Content-Security-Policy',
			) ?? '';

		const index = await cspFor('/');
		assert.ok(!index.includes('example.com'), `/ received another page's CSP: ${index}`);

		const blog = await cspFor('/blog/');
		assert.ok(blog.includes('https://blog.example.com'), `/blog/ CSP: ${blog}`);
		assert.ok(!blog.includes('https://blog-post.example.com'), `/blog/ CSP: ${blog}`);
	});
});
