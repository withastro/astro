import * as assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type Fixture, loadFixture } from './test-utils.ts';

describe('Prerendering with a Vite mode', () => {
	let fixture: Fixture;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/prerender-cloudflare-env/',
			mode: 'staging',
		});
		await fixture.build();
	});

	after(async () => {
		await fixture.clean();
	});

	it('prerenders with the vars resolved for the selected mode', async () => {
		const html = await fixture.readFile('/client/index.html');
		assert.ok(html.includes('<h1 id="environment">staging</h1>'));
	});
});
