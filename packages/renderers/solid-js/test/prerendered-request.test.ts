import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getRequestEvent } from '@solidjs/web';
import renderer from '../dist/server.js';

/**
 * A request carrying Astro's prerender trap: `createRequest` redefines
 * `headers` as a getter that logs `Astro.request.headers` on every read, so
 * the regression this covers is observable as a read count rather than as
 * output.
 */
function trapHeaders(url = 'http://localhost:4321/') {
	const request = new Request(url);
	const headers = request.headers;
	let reads = 0;
	Object.defineProperty(request, 'headers', {
		get() {
			reads++;
			return headers;
		},
	});
	return { request, reads: () => reads };
}

function render(request: Request, isPrerendered: boolean, Component: () => unknown) {
	const result = {
		request,
		isPrerendered,
		createAstro: () => ({ locals: {} }),
	};
	return (
		renderer.renderToStaticMarkup as (
			this: { result: unknown },
			Component: unknown,
			props: Record<string, unknown>,
			slots: Record<string, unknown>,
			metadata: Record<string, unknown>,
		) => Promise<{ html: string }>
	).call({ result }, Component, {}, {}, { hydrate: true });
}

describe('@astrojs/solid-js-renderer: the request behind getRequestEvent()', () => {
	it('hands an on-demand route its own request', async () => {
		const { request } = trapHeaders();
		let seen: Request | undefined;
		await render(request, false, () => {
			seen = getRequestEvent()?.request;
			return 'ok';
		});
		assert.equal(seen, request);
	});

	it('does not read the headers of a prerendered route, and still provides a request', async () => {
		const { request, reads } = trapHeaders('http://localhost:4321/about/');
		let seen: Request | undefined;
		await render(request, true, () => {
			seen = getRequestEvent()?.request;
			return 'ok';
		});

		assert.equal(reads(), 0, 'rendering must not read request.headers of a prerendered route');
		assert.ok(seen, 'getRequestEvent() should still answer during prerendering');
		assert.notEqual(seen, request, 'the trapped request must not be the one handed over');
		assert.equal(seen.url, request.url);
		assert.equal(seen.method, request.method);
		// Astro gives a prerendered route no headers, so the copy loses nothing.
		assert.deepEqual([...seen.headers], []);
	});
});
