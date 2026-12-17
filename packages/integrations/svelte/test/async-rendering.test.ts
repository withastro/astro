import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { load as cheerioLoad } from 'cheerio';
import { loadFixture, type Fixture } from './test-utils.ts';

let fixture: Fixture;

describe('Async rendering', () => {
	before(async () => {
		fixture = await loadFixture({
			root: new URL('./fixtures/async-rendering/', import.meta.url),
		});
	});

	describe('build', () => {
		before(async () => {
			await fixture.build();
		});

		it('Can render async components', async () => {
			const html = await fixture.readFile('/index.html');
			const $ = cheerioLoad(html);

			assert.equal($('.weather').text(), 'The current temperature at KSC is 21°C.');
		});
	});
});
