import * as assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type DevServer, type Fixture, loadFixture } from './test-utils.ts';

describe('ExternalImageService', () => {
	let fixture: Fixture;
	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/external-image-service/',
		});
		await fixture.build();
	});

	after(async () => {
		// await fixture.clean();
	});

	it('has correct image service', async () => {
		const files = await fixture.glob('server/**/image-service*');
		// the image service seems to be bundled inside the entry point
		const outFileToCheck = await fixture.readFile(files[0]);
		assert.equal(outFileToCheck.includes('cdn-cgi/image'), true);
	});

	it('configures URL transformations for the remote patterns', async () => {
		const config = JSON.parse(
			await fixture.readFile('../.cloudflare/output/v1/workers/default/worker.config.json'),
		);
		assert.deepEqual(config.images.urlTransformations, {
			enabled: true,
			allowedOrigins: ['cms.example.com/images/'],
		});
	});
});

describe('ExternalImageService dev mode', () => {
	let fixture: Fixture;
	let devServer: DevServer;
	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/external-image-service/',
		});
		devServer = await fixture.startDevServer();
	});

	after(async () => {
		await devServer.stop();
	});

	it('transforms /cdn-cgi/image/ URLs in dev mode', async () => {
		const html = await (await fixture.fetch('/')).text();
		const src = /src="(\/cdn-cgi\/image\/[^"]+)"/.exec(html)?.[1].replaceAll('&#38;', '&');
		assert.ok(src, 'expected a /cdn-cgi/image/ URL in dev mode');

		const res = await fixture.fetch(src, { headers: { Accept: 'image/webp' } });
		assert.equal(res.status, 200);
		assert.equal(res.headers.get('content-type'), 'image/webp');
	});
});
