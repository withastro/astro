import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import { type Fixture, loadFixture } from './test-utils.ts';

// The fixture doesn't depend on `@napi-rs/image` directly, so it can't be resolved from its root
// and must be resolved from `@astrojs/image-napi`, like under a strict pnpm install.
describe('Image service with a native dependency', () => {
	let fixture: Fixture;

	before(async () => {
		fixture = await loadFixture({ root: './fixtures/core-image-native-service/' });
		await fixture.build();
	});

	it('generates images in a static build', async () => {
		const $ = cheerio.load(await fixture.readFile('/index.html'));
		const src = $('#image').attr('src');
		assert.ok(src?.endsWith('.webp'), `expected a generated webp image, got ${src}`);
		assert.ok(await fixture.readFile(src, null));
	});
});
