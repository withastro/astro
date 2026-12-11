import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import testAdapter from './test-adapter.ts';
import { loadFixture, type Fixture } from './test-utils.ts';

describe('AstroConfig - config.output', () => {
	describe(`output: 'server'`, () => {
		describe('deploy config provided', () => {
			let fixture: Fixture;

			before(async () => {
				fixture = await loadFixture({
					// This is just a random fixture to test, doesn't matter.
					root: './fixtures/astro-basic/',
					adapter: testAdapter(),
					output: 'server',
					outDir: './dist/config-mode-deploy-config-provided/',
					cacheDir: './node_modules/.astro-test/config-mode-deploy-config-provided/',
				});
				await fixture.build();
			});

			it('Builds an SSR-able app', async () => {
				const app = await fixture.loadTestAdapterApp();
				const request = new Request('http://example.com/');
				const response = await app.render(request);
				assert.equal(response.status, 200);
				assert.equal(response.headers.get('content-type'), 'text/html');
				const html = await response.text();
				assert.equal(html.length > 0, true);
			});
		});

		describe('deploy config omitted', () => {
			let fixture: Fixture;

			before(async () => {
				fixture = await loadFixture({
					// This is just a random fixture to test, doesn't matter.
					root: './fixtures/astro-basic/',
					output: 'server',
					outDir: './dist/config-mode-deploy-config-omitted/',
					cacheDir: './node_modules/.astro-test/config-mode-deploy-config-omitted/',
				});
			});

			it('Throws during the build', async () => {
				let built = false;
				try {
					await fixture.build();
					built = true;
				} catch (err) {
					assert.equal(err instanceof Error, true);
					assert.match((err as Error).message, /without an adapter/);
				}

				assert.equal(built, false, 'Should not have built');
			});
		});
	});

	describe(`output: 'static'`, () => {
		describe('Output config omitted', () => {
			let fixture: Fixture;

			before(async () => {
				fixture = await loadFixture({
					// This is just a random fixture to test, doesn't matter.
					root: './fixtures/astro-basic/',
					output: 'static',
					outDir: './dist/config-mode-output-config-omitted/',
					cacheDir: './node_modules/.astro-test/config-mode-output-config-omitted/',
				});
				await fixture.build();
			});

			it('Builds to static HTML', async () => {
				let html = '';
				try {
					html = await fixture.readFile('/index.html');
				} catch {
					assert.equal(false, true, 'Could not find the file, which mean it did not build.');
				}
				assert.equal(html.length > 0, true);
			});
		});

		describe('deploy config provided', () => {
			let fixture: Fixture;

			before(async () => {
				fixture = await loadFixture({
					// This is just a random fixture to test, doesn't matter.
					root: './fixtures/astro-basic/',
					adapter: testAdapter(),
					output: 'static',
					outDir: './dist/config-mode-static-adapter/',
					cacheDir: './node_modules/.astro-test/config-mode-static-adapter/',
				});
				await fixture.build();
			});

			it('prerenders pages to the client directory', async () => {
				assert.match(await fixture.readFile('/client/index.html'), /Hello world!/);
			});
		});
	});
});
