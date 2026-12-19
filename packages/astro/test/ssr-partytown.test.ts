import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, relative, sep } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { load as cheerioLoad } from 'cheerio';
import testAdapter from './test-adapter.ts';
import { type Fixture, loadFixture } from './test-utils.ts';

describe('Using the Partytown integration in SSR', () => {
	let fixture: Fixture;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/ssr-partytown/',
			adapter: testAdapter(),
			output: 'server',
			outDir: './dist/ssr-partytown/',
		});
		await fixture.build();
	});

	it('Has the scripts in the page', async () => {
		const app = await fixture.loadTestAdapterApp();
		const request = new Request('http://example.com/');
		const response = await app.render(request);
		const html = await response.text();
		const $ = cheerioLoad(html);
		assert.equal($('script').length, 1);
	});

	it('The partytown scripts are in the manifest', async () => {
		const app = await fixture.loadTestAdapterApp();
		const partytownScript = '/~partytown/partytown-sw.js';
		const assets = app.manifest.assets;
		let found = false;
		for (const asset of assets) {
			if (asset === partytownScript) {
				found = true;
				break;
			}
		}
		assert.equal(found, true);
	});
});

describe('Partytown in development', () => {
	let fixture: Fixture;
	let server: Awaited<ReturnType<Fixture['startDevServer']>>;

	before(async () => {
		fixture = await loadFixture({ root: './fixtures/ssr-partytown/', base: '/docs' });
		server = await fixture.startDevServer();
	});

	after(() => server.stop());

	it('serves the installed library and debug files with their MIME types', async () => {
		const resolve = createRequire(
			new URL('./fixtures/ssr-partytown/astro.config.mjs', import.meta.url),
		).resolve;
		const library = createRequire(resolve('@astrojs/partytown')).resolve(
			'@qwik.dev/partytown/package.json',
		);
		const dir = join(library, '../lib');
		const types = new Map([
			['.js', 'text/javascript'],
			['.html', 'text/html;charset=utf-8'],
		]);
		for (const file of await readdir(dir, { recursive: true, withFileTypes: true })) {
			if (!file.isFile()) continue;
			const type = types.get(extname(file.name));
			assert.ok(type, `Missing MIME type for ${file.name}`);
			const filename = join(file.parentPath, file.name);
			const path = relative(dir, filename).split(sep).join('/');
			const response = await fixture.fetch(`/docs/~partytown/${path}?v=1`);
			assert.equal(response.status, 200, path);
			assert.equal(response.headers.get('content-type'), type);
			assert.equal(await response.text(), await readFile(filename, 'utf8'));
		}
	});

	it('honors conditional requests', async () => {
		const url = '/docs/~partytown/partytown.js';
		const response = await fixture.fetch(url);
		const etag = response.headers.get('etag');
		assert.ok(etag);
		const cached = await fixture.fetch(url, { headers: { 'If-None-Match': etag } });
		assert.equal(cached.status, 304);
		assert.equal(await cached.text(), '');
	});

	it('serves byte ranges and rejects unsatisfiable ranges', async () => {
		const url = '/docs/~partytown/partytown.js';
		const full = await (await fixture.fetch(url)).bytes();
		const partial = await fixture.fetch(url, { headers: { Range: 'bytes=0-0' } });
		assert.equal(partial.status, 206);
		assert.equal(partial.headers.get('content-range'), `bytes 0-0/${full.length}`);
		assert.deepEqual(await partial.bytes(), full.slice(0, 1));
		const invalid = await fixture.fetch(url, { headers: { Range: 'bytes=99999999-' } });
		assert.equal(invalid.status, 416);
	});

	it('leaves unrelated paths, missing files and paths outside the library to Astro', async () => {
		for (const path of ['partytown.js', '~partytown/missing.js', '~partytown/..%2Fpackage.json']) {
			assert.equal((await fixture.fetch(`/docs/${path}`)).status, 404, path);
		}
	});
});

it('mounts Partytown at a custom path', async (t) => {
	const fixture = await loadFixture({
		root: './fixtures/ssr-partytown/',
		configFile: './custom.config.mjs',
	});
	const server = await fixture.startDevServer();
	t.after(() => server.stop());
	assert.equal((await fixture.fetch('/custom/partytown.js')).status, 200);
	assert.equal((await fixture.fetch('/~partytown/partytown.js')).status, 404);
});
