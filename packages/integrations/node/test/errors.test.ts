import assert from 'node:assert/strict';
import { get } from 'node:http';
import { once } from 'node:events';
import type { IncomingMessage } from 'node:http';
import { after, before, describe, it } from 'node:test';
import nodejs from '../dist/index.js';
import { type AdapterServer, loadFixture, waitServerListen } from './test-utils.ts';

describe('Errors', () => {
	let server: AdapterServer;

	before(async () => {
		const fixture = await loadFixture({
			root: './fixtures/errors/',
			output: 'server',
			adapter: nodejs({ mode: 'standalone' }),
		});
		await fixture.build();
		const { startServer } = await fixture.loadAdapterEntryModule();
		server = startServer().server;
		await waitServerListen(server.server);
	});

	after(() => server.stop());

	for (const page of ['in-stream', 'generator']) {
		it(`terminates the response when ${page} fails during rendering`, async () => {
			const request = get(`http://${server.host}:${server.port}/${page}`);
			const [response] = (await once(request, 'response')) as [IncomingMessage];
			assert.equal(response.statusCode, 200);
			let body = '';
			await assert.rejects(
				async () => {
					for await (const chunk of response) body += chunk;
				},
				{ code: 'ECONNRESET' },
			);
			assert.ok(body.endsWith('Internal server error'), body);
			assert.equal(response.complete, false);
		});
	}
});
