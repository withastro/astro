import * as assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { before, describe, it } from 'node:test';
import nodejs from '../dist/index.js';
import {
	createRequestAndResponse,
	type Fixture,
	loadFixture,
	waitServerListen,
} from './test-utils.ts';

let fixture: Fixture;

describe('Node Adapter Headers', () => {
	describe('streaming', () => {
		before(async () => {
			fixture = await loadFixture({
				root: './fixtures/headers/',
				output: 'server',
				adapter: nodejs({ mode: 'middleware' }),
			});
			await fixture.build();
		});

		it('Endpoint Simple Headers', async () => {
			await runTest('/endpoints/simple', {
				'content-type': 'text/plain;charset=utf-8',
				'x-hello': 'world',
			});
		});

		it('Endpoint Astro Single Cookie Header', async () => {
			await runTest('/endpoints/astro-cookies-single', {
				'content-type': 'text/plain;charset=utf-8',
				'set-cookie': 'from1=astro1',
			});
		});

		it('Endpoint Astro Multi Cookie Header', async () => {
			await runTest('/endpoints/astro-cookies-multi', {
				'content-type': 'text/plain;charset=utf-8',
				'set-cookie': ['from1=astro1', 'from2=astro2'],
			});
		});

		it('Endpoint Response Single Cookie Header', async () => {
			await runTest('/endpoints/response-cookies-single', {
				'content-type': 'text/plain;charset=utf-8',
				'set-cookie': 'hello1=world1',
			});
		});

		it('Endpoint Response Multi Cookie Header', async () => {
			await runTest('/endpoints/response-cookies-multi', {
				'content-type': 'text/plain;charset=utf-8',
				'set-cookie': ['hello1=world1', 'hello2=world2'],
			});
		});

		it('Endpoint Complex Headers Kitchen Sink', async () => {
			await runTest('/endpoints/kitchen-sink', {
				'content-type': 'text/plain;charset=utf-8',
				'x-single': 'single',
				'x-triple': 'one, two, three',
				'set-cookie': ['hello1=world1', 'hello2=world2'],
			});
		});

		it('Endpoint Astro and Response Single Cookie Header', async () => {
			await runTest('/endpoints/astro-response-cookie-single', {
				'content-type': 'text/plain;charset=utf-8',
				'set-cookie': ['from1=response1', 'from1=astro1'],
			});
		});

		it('Endpoint Astro and Response Multi Cookie Header', async () => {
			await runTest('/endpoints/astro-response-cookie-multi', {
				'content-type': 'text/plain;charset=utf-8',
				'set-cookie': ['from1=response1', 'from2=response2', 'from3=astro1', 'from4=astro2'],
			});
		});

		it('Endpoint Response Empty Headers Object', async () => {
			await runTest('/endpoints/response-empty-headers-object', {
				'content-type': 'text/plain;charset=UTF-8',
			});
		});

		it('Endpoint Response undefined Headers Object', async () => {
			await runTest('/endpoints/response-undefined-headers-object', {
				'content-type': 'text/plain;charset=UTF-8',
			});
		});

		it('Component Astro Single Cookie Header', async () => {
			await runTest('/astro/component-astro-cookies-single', {
				'content-type': 'text/html',
				'set-cookie': 'from1=astro1',
			});
		});

		it('Component Astro Multi Cookie Header', async () => {
			await runTest('/astro/component-astro-cookies-multi', {
				'content-type': 'text/html',
				'set-cookie': ['from1=astro1', 'from2=astro2'],
			});
		});

		it('Component Response Single Cookie Header', async () => {
			await runTest('/astro/component-response-cookies-single', {
				'content-type': 'text/html',
				'set-cookie': 'from1=value1',
			});
		});

		it('Component Response Multi Cookie Header', async () => {
			await runTest('/astro/component-response-cookies-multi', {
				'content-type': 'text/html',
				'set-cookie': ['from1=value1', 'from2=value2'],
			});
		});

		it('Component Astro and Response Single Cookie Header', async () => {
			await runTest('/astro/component-astro-response-cookie-single', {
				'content-type': 'text/html',
				'set-cookie': ['from1=response1', 'from1=astro1'],
			});
		});

		it('Component Astro and Response Multi Cookie Header', async () => {
			await runTest('/astro/component-astro-response-cookie-multi', {
				'content-type': 'text/html',
				'set-cookie': ['from1=response1', 'from2=response2', 'from3=astro1', 'from4=astro2'],
			});
		});

		it('sends several chunks', async (t) => {
			const handler = await fixture.loadNodeAdapterHandler();

			const { req, res, done } = createRequestAndResponse({
				method: 'GET',
				url: '/astro/component-simple',
			});

			handler(req, res);

			req.send();

			const chunks = await done;
			assert.equal(chunks.length, 3);
			const response = await fetchComponent(t);
			assert.equal(response.headers.get('transfer-encoding'), 'chunked');
			assert.equal(response.headers.get('content-length'), null);
		});
	});

	describe('without streaming', () => {
		before(async () => {
			fixture = await loadFixture({
				root: './fixtures/headers/',
				output: 'server',
				adapter: nodejs({ mode: 'middleware', experimentalDisableStreaming: true }),
			});
			await fixture.build();
		});

		it('sends a single chunk', async (t) => {
			const handler = await fixture.loadNodeAdapterHandler();

			const { req, res, done } = createRequestAndResponse({
				method: 'GET',
				url: '/astro/component-simple',
			});

			handler(req, res);

			req.send();

			const chunks = await done;
			assert.equal(chunks.length, 1);
			const response = await fetchComponent(t);
			assert.equal(response.headers.get('transfer-encoding'), null);
			assert.equal(response.headers.get('content-length'), String(chunks[0].byteLength));
		});
	});
});

async function fetchComponent(t: import('node:test').TestContext) {
	const handler = await fixture.loadNodeAdapterHandler();
	const server = createServer(handler);
	server.listen(0, '127.0.0.1');
	await waitServerListen(server);
	t.after(() => server[Symbol.asyncDispose]());
	const { port } = server.address() as AddressInfo;
	const response = await fetch(`http://127.0.0.1:${port}/astro/component-simple`);
	assert.equal(response.status, 200);
	assert.match(await response.text(), /<p>hello world<\/p>/);
	return response;
}

async function runTest(url: string, expectedHeaders: Record<string, string | string[]>) {
	const handler = await fixture.loadNodeAdapterHandler();

	const { req, res, done } = createRequestAndResponse({
		method: 'GET',
		url,
	});

	handler(req, res);

	req.send();

	await done;
	const headers = res.getHeaders();

	assert.deepEqual(headers, expectedHeaders);
}
