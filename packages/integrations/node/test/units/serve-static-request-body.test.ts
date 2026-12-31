import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createStaticHandler } from '../../dist/serve-static.js';

describe('createStaticHandler', () => {
	let server: http.Server;
	let port: number;
	let bodyAccessedBeforeSsr: boolean | undefined;

	// Use a missing client directory so every request falls through to the SSR handler.
	const options = {
		server: new URL('../../dist/', import.meta.url).href,
		client: new URL('../../dist-client-missing/', import.meta.url).href,
		port: 0,
	};

	before(async () => {
		const app = {
			removeBase: (p: string) => p,
			match: (request: Request) => (request.method === 'GET' ? { prerender: true } : undefined),
			manifest: { trailingSlash: 'ignore', buildFormat: 'directory', assetsDir: '_astro' },
		};
		const handler = createStaticHandler(app as any, options as any, [
			{ pathname: 'one/', headers: [{ key: 'X-Test', value: '1' }] },
			{ pathname: '/one', headers: [{ key: 'X-Test', value: '2' }] },
		]);

		server = http.createServer((req, res) => {
			// Any Request built with `req` as its body reads `req[Symbol.asyncIterator]`,
			// so this records whether the route-matching Request touched the body (#18561).
			let accessed = false;
			const iterator = req[Symbol.asyncIterator];
			Object.defineProperty(req, Symbol.asyncIterator, {
				configurable: true,
				get() {
					accessed = true;
					return iterator;
				},
			});
			handler(req, res, () => {
				bodyAccessedBeforeSsr = accessed;
				res.end();
			});
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		port = (server.address() as AddressInfo).port;
	});

	after(() => {
		server.close();
	});

	it('can start with malformed paths in _headers.json', () => {
		for (const invalid of [{}, [null], [{ pathname: 1 }]]) {
			assert.doesNotThrow(() => createStaticHandler({} as any, options as any, invalid as any));
		}
	});

	it('uses the first matching headers when paths normalize to the same route', async () => {
		const res = await fetch(`http://127.0.0.1:${port}/one`);
		assert.equal(res.headers.get('X-Test'), '1');
		const other = await fetch(`http://127.0.0.1:${port}/other`);
		assert.equal(other.headers.get('X-Test'), null);
	});

	it('does not touch the request body when matching routes for static headers', async () => {
		await fetch(`http://127.0.0.1:${port}/echo`, { method: 'POST', body: 'hello' });
		assert.equal(bodyAccessedBeforeSsr, false);
	});
});
