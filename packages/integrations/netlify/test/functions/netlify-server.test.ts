import * as assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import netlify from '@astrojs/netlify';
import * as cheerio from 'cheerio';
import { type Fixture, loadFixture } from '../test-utils.ts';

const root = new URL('./fixtures/netlify-server/', import.meta.url);
const serverEntry = new URL('./.netlify/v2/server/index.mjs', root);
const ssrFunction = new URL('./.netlify/v1/functions/ssr/ssr.mjs', root);

const frameworksConfig = new URL('./.netlify/v1/config.json', root);
const { version } = JSON.parse(
	await readFile(new URL('../../package.json', import.meta.url), 'utf8'),
);

async function readFrameworksConfig() {
	return JSON.parse(await readFile(frameworksConfig, 'utf8'));
}

// Node caches modules by URL, so each describe imports a handler from a path no earlier describe
// has imported. The others read the build output instead.
async function readServerConfig() {
	const source = await readFile(serverEntry, 'utf8');
	const match = source.match(/export const config = ([\s\S]*);\s*$/);
	assert.ok(match, 'the server entry exports a config');
	return JSON.parse(match[1]);
}

describe('Netlify Server', { timeout: 120000 }, () => {
	describe("onDemandRendering: 'server'", () => {
		let fixture: Fixture;
		let handler: (request: Request, context: object) => Promise<Response>;

		before(async () => {
			fixture = await loadFixture({ root });
			await fixture.build();
			({ default: handler } = await import(serverEntry.href));
		});

		it('emits the server through the Frameworks API instead of the SSR function', () => {
			assert.equal(existsSync(serverEntry), true);
			assert.equal(existsSync(ssrFunction), false);
			assert.equal(existsSync(new URL('./netlify/server/', root)), false);
		});

		it('only sets includedFiles in the server config', async () => {
			assert.deepEqual(await readServerConfig(), { includedFiles: ['astro/**'] });
		});

		it('names the adapter as the server generator through the Frameworks API config', async () => {
			const { server } = await readFrameworksConfig();
			assert.deepEqual(server, { generator: `@astrojs/netlify@${version}` });
		});

		it('renders on-demand pages', async () => {
			const resp = await handler(new Request('http://example.com/team/ada'), {});
			assert.equal(resp.status, 200);
			assert.match(await resp.text(), /Team member.*ada/);
		});

		it('renders the static 404 page', async () => {
			const resp = await handler(new Request('http://example.com/nonexistent-page'), {});
			assert.equal(resp.status, 404);
			assert.match(await resp.text(), /This is my static 404 page/);
		});

		it('passes the Netlify context to locals and runs the middleware', async () => {
			const resp = await handler(new Request('http://example.com/ctx'), {
				requestId: 'test-request-id',
				ip: '203.0.113.7',
			});
			const $ = cheerio.load(await resp.text());
			assert.equal($('#request-id').text(), 'test-request-id');
			assert.equal($('#client-address').text(), '203.0.113.7');
			assert.equal($('#middleware').text(), 'yes');
		});

		it('includes the files from includeFiles next to the traced code', async () => {
			assert.equal(
				existsSync(
					new URL(
						'./.netlify/v2/server/astro/packages/integrations/netlify/test/functions/fixtures/netlify-server/files/data.txt',
						root,
					),
				),
				true,
			);
			const resp = await handler(new Request('http://example.com/file'), {});
			const $ = cheerio.load(await resp.text());
			assert.equal($('#file').text().trim(), 'included data');
		});

		it('caches on-demand pages with cacheOnDemandPages', async () => {
			const resp = await handler(new Request('http://example.com/team/ada'), {});
			assert.equal(
				resp.headers.get('CDN-Cache-Control'),
				'public, max-age=31536000, must-revalidate',
			);
		});

		it('leaves redirects to on-demand pages to Astro instead of rewriting them', async () => {
			const redirects = await fixture.readFile('./_redirects').catch(() => '');
			assert.equal(redirects.includes('/.netlify/functions/ssr'), false);

			const resp = await handler(new Request('http://example.com/people/ada'), {});
			assert.equal(resp.status, 301);
			assert.equal(resp.headers.get('Location'), '/team/ada');
		});

		after(async () => {
			await fixture.clean();
		});
	});

	describe('onDemandRendering with server settings and edge middleware', () => {
		let fixture: Fixture;

		before(async () => {
			fixture = await loadFixture({
				root,
				adapter: netlify({
					onDemandRendering: {
						type: 'server',
						region: 'fra',
						size: 'medium',
						scale: { min: 1, max: 2 },
						excludedPath: ['/legacy/*'],
					},
					middlewareMode: 'edge',
				}),
			});
			await fixture.build();
		});

		it('writes the settings to the server config', async () => {
			assert.deepEqual(await readServerConfig(), {
				region: 'fra',
				size: 'medium',
				scale: { min: 1, max: 2 },
				excludedPath: ['/legacy/*'],
				includedFiles: ['astro/**'],
			});
		});

		it('emits the middleware as an edge function in front of the server', () => {
			assert.equal(
				existsSync(new URL('./.netlify/v1/edge-functions/middleware/middleware.mjs', root)),
				true,
			);
			assert.equal(existsSync(serverEntry), true);
			assert.equal(existsSync(ssrFunction), false);
		});

		after(async () => {
			await fixture.clean();
		});
	});

	describe("onDemandRendering: 'functions'", () => {
		let fixture: Fixture;

		before(async () => {
			fixture = await loadFixture({
				root,
				adapter: netlify({ onDemandRendering: 'functions' }),
			});
			await fixture.build();
		});

		it('emits the SSR function instead of the server', async () => {
			assert.equal(existsSync(ssrFunction), true);
			assert.equal(existsSync(serverEntry), false);
			assert.equal((await readFrameworksConfig()).server, undefined);
		});

		it('leaves redirects to on-demand pages to Astro instead of rewriting them', async () => {
			const redirects = await fixture.readFile('./_redirects').catch(() => '');
			assert.equal(redirects.includes('/.netlify/functions/ssr'), false);

			const { default: handler } = await import(`${ssrFunction.href}?functions`);
			const resp = await handler(new Request('http://example.com/people/ada'), {});
			assert.equal(resp.status, 301);
			assert.equal(resp.headers.get('Location'), '/team/ada');
		});

		after(async () => {
			await fixture.clean();
		});
	});

	describe('onDemandRendering with function settings and edge middleware settings', () => {
		let fixture: Fixture;

		before(async () => {
			fixture = await loadFixture({
				root,
				adapter: netlify({
					onDemandRendering: {
						type: 'functions',
						memory: '2gb',
						region: 'fra',
						excludedPath: '/legacy/*',
						// Settings the adapter owns can't be overridden.
						...({ path: '/only-this' } as object),
					},
					middlewareMode: {
						type: 'edge',
						onError: 'bypass',
						excludedPath: ['/health'],
					},
				}),
			});
			await fixture.build();
		});

		it('writes the settings to the SSR function config', async () => {
			const { config } = await import(`${ssrFunction.href}?settings`);
			assert.deepEqual(config, {
				memory: '2gb',
				region: 'fra',
				excludedPath: '/legacy/*',
				includedFiles: ['**/*'],
				name: 'Astro SSR',
				nodeBundler: 'none',
				generator: `@astrojs/netlify@${version}`,
				path: '/*',
				preferStatic: true,
			});
		});

		it('writes the settings to the middleware config', async () => {
			const { config } = await import(
				new URL('./.netlify/v1/edge-functions/middleware/middleware.mjs', root).href
			);
			assert.deepEqual(config, {
				onError: 'bypass',
				name: 'Astro Middleware',
				generator: `@astrojs/netlify@${version}`,
				path: '/*',
				excludedPath: ['/_astro/*', '/.netlify/images/*', '/health'],
			});
		});

		after(async () => {
			await fixture.clean();
		});
	});
});
