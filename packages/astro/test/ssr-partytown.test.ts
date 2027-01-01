import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { load as cheerioLoad } from 'cheerio';
import testAdapter from './test-adapter.ts';
import { type DevServer, type Fixture, loadFixture } from './test-utils.ts';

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

const integration = createRequire(
	new URL('../../integrations/partytown/package.json', import.meta.url),
);
const libDir = join(dirname(integration.resolve('@qwik.dev/partytown/package.json')), 'lib');

it('covers every file extension shipped by Partytown', async () => {
	const files = await readdir(libDir, { recursive: true, withFileTypes: true });
	const extensions = files.filter((file) => file.isFile()).map((file) => extname(file.name));
	assert.deepEqual(new Set(extensions), new Set(['.js', '.html']));
});

describe('Partytown in development', () => {
	let fixture: Fixture;
	let devServer: DevServer;
	const script = '/docs/~partytown/partytown.js';

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/ssr-partytown/',
			base: '/docs',
			outDir: './dist/partytown-dev/',
			cacheDir: './node_modules/.astro-test/partytown-dev/',
		});
		devServer = await fixture.startDevServer();
	});

	after(() => devServer.stop());

	it('serves JavaScript under the configured base with a query string', async () => {
		const response = await fixture.fetch(`${script}?v=1`);
		assert.equal(response.status, 200);
		assert.equal(response.headers.get('content-type'), 'text/javascript');
		assert.equal(await response.text(), await readFile(join(libDir, 'partytown.js'), 'utf8'));
	});

	it('serves the sandbox as UTF-8 HTML', async () => {
		const response = await fixture.fetch('/docs/~partytown/partytown-sandbox-sw.html');
		assert.equal(response.status, 200);
		assert.equal(response.headers.get('content-type'), 'text/html;charset=utf-8');
		assert.equal(
			await response.text(),
			await readFile(join(libDir, 'partytown-sandbox-sw.html'), 'utf8'),
		);
	});

	it('serves the debug version of the script', async () => {
		const response = await fixture.fetch('/docs/~partytown/debug/partytown.js');
		assert.equal(response.status, 200);
		assert.equal(response.headers.get('content-type'), 'text/javascript');
		assert.equal(await response.text(), await readFile(join(libDir, 'debug/partytown.js'), 'utf8'));
	});

	it('returns 304 for a matching ETag', async () => {
		const response = await fixture.fetch(script);
		const etag = response.headers.get('etag');
		assert.ok(etag);
		const cached = await fixture.fetch(script, { headers: { 'If-None-Match': etag } });
		assert.equal(cached.status, 304);
		assert.equal(await cached.text(), '');
	});

	it('returns only the first byte for bytes=0-0', async () => {
		const full = await readFile(join(libDir, 'partytown.js'));
		const response = await fixture.fetch(script, { headers: { Range: 'bytes=0-0' } });
		assert.equal(response.status, 206);
		assert.equal(response.headers.get('content-range'), `bytes 0-0/${full.length}`);
		assert.deepEqual(await response.bytes(), Uint8Array.of(full[0]));
	});

	it('returns 416 for a range starting at the end of the file', async () => {
		const { size } = await stat(join(libDir, 'partytown.js'));
		const response = await fixture.fetch(script, { headers: { Range: `bytes=${size}-` } });
		assert.equal(response.status, 416);
		assert.equal(response.headers.get('content-range'), `bytes */${size}`);
	});

	it('ignores requests outside the configured mount', async () => {
		assert.equal((await fixture.fetch('/docs/partytown.js')).status, 404);
	});

	it('returns 404 for a missing script', async () => {
		assert.equal((await fixture.fetch('/docs/~partytown/missing.js')).status, 404);
	});

	it('does not serve files outside the library directory', async () => {
		assert.equal((await fixture.fetch('/docs/~partytown/..%2Fpackage.json')).status, 404);
	});
});

it('mounts Partytown at a custom path', async (t) => {
	const fixture = await loadFixture({
		root: './fixtures/ssr-partytown/',
		configFile: './custom.config.mjs',
		outDir: './dist/partytown-custom/',
		cacheDir: './node_modules/.astro-test/partytown-custom/',
	});
	const devServer = await fixture.startDevServer();
	t.after(() => devServer.stop());
	assert.equal((await fixture.fetch('/custom/partytown.js')).status, 200);
	assert.equal((await fixture.fetch('/~partytown/partytown.js')).status, 404);
});
