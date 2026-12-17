import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type DevServer, type Fixture, loadFixture } from './test-utils.ts';

const UPDATED_CONTENT = '---\ntitle: HMR Markdown\n---\n\nUpdated content\n';

describe('HMR: Markdown updates', () => {
	let fixture: Fixture;
	let devServer: DevServer;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/hmr-markdown/',
			outDir: './dist/hmr-markdown/',
		});
		devServer = await fixture.startDevServer();
	});

	after(async () => {
		await devServer.stop();
		fixture.resetAllFiles();
	});

	it('should update HTML when markdown changes', { timeout: 30_000 }, async (t) => {
		const urls = ['/', '/blog/post'];
		for (const url of urls) {
			const response = await fixture.fetch(url, { signal: t.signal });
			assert.equal(response.status, 200);
			assert.match(await response.text(), /Original content/);
		}

		await fixture.editFile('/src/content/blog/post.md', UPDATED_CONTENT, false);
		for (const url of urls) {
			await t.waitFor(
				async () => {
					const response = await fixture.fetch(url, { signal: t.signal });
					const html = await response.text();
					assert.equal(response.status, 200);
					assert.ok(html.includes('Updated content'), `Expected updated content at ${url}`);
				},
				{ timeout: 10_000 },
			);
		}
	});
});
