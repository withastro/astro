import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { type Fixture, loadFixture } from './test-utils.ts';

describe('Serverless prerender', () => {
	let fixture: Fixture;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/serverless-prerender/',
		});
		await fixture.build({});
	});

	it('build successful', { timeout: 30000 }, async () => {
		assert.ok(await fixture.readFile('../.vercel/output/static/index.html'));
	});

	it('server entry does not import build-only dependencies', { timeout: 30000 }, async () => {
		const functionConfig = JSON.parse(
			await fixture.readFile('../.vercel/output/functions/_render.func/.vc-config.json'),
		);
		const entry = await fixture.readFile(
			`../.vercel/output/functions/_render.func/${functionConfig.handler}`,
		);
		assert.doesNotMatch(entry, /["']rolldown["']/);
		assert.doesNotMatch(entry, /["']@vercel\/routing-utils["']/);
	});

	it('outDir is tree-shaken if not needed', { timeout: 30000 }, async () => {
		const files = await fixture.glob(
			'../.vercel/output/functions/_render.func/**/pages/_image.astro.mjs',
		);
		assert.deepEqual(files, []);
	});

	it('copies includeFiles into the render function', async () => {
		const files = await fixture.glob('../.vercel/output/functions/_render.func/**/included.js');
		assert.equal(files.length, 1);
		assert.equal(await fixture.readFile(files[0]), "'works'");
	});
});

describe('Serverless hybrid rendering', () => {
	let fixture: Fixture;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/serverless-prerender/',
			output: 'static',
		});
		await fixture.build({});
	});

	it('build successful', { timeout: 30000 }, async () => {
		assert.ok(await fixture.readFile('../.vercel/output/static/index.html'));
	});
});
