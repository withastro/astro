import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { type DevServer, type Fixture, loadFixture } from './test-utils.ts';

const NEW_PAGE_CONTENT = `---
---
<html>
  <head><title>New Page</title></head>
  <body><h1>New Page Created via HMR</h1></body>
</html>
`;

describe('HMR: New page detection', () => {
	let fixture: Fixture;
	let devServer: DevServer;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/hmr-new-page/',
			outDir: './dist/hmr-new-page/',
		});
		devServer = await fixture.startDevServer();
	});

	after(async () => {
		await devServer.stop();
	});

	it('should return 200 for index page', async () => {
		const response = await fixture.fetch('/');
		assert.equal(response.status, 200);
	});

	it('should return 404 for nonexistent page', async () => {
		const response = await fixture.fetch('/new-page');
		assert.equal(response.status, 404);
	});

	it('detects page creation and removal without a server restart', async (t) => {
		const page = new URL('src/pages/new-page.astro', fixture.config.root);
		await fs.promises.writeFile(page, NEW_PAGE_CONTENT, { flag: 'wx' });
		t.after(() => fs.promises.rm(page, { force: true }));
		await t.waitFor(
			async () => {
				const response = await fixture.fetch('/new-page');
				assert.match(await response.text(), /New Page Created via HMR/);
				assert.equal(response.status, 200);
			},
			{ timeout: 10_000 },
		);

		await fs.promises.unlink(page);
		await t.waitFor(
			async () => {
				const response = await fixture.fetch('/new-page');
				await response.arrayBuffer();
				assert.equal(response.status, 404);
			},
			{ timeout: 10_000 },
		);
	});
});
