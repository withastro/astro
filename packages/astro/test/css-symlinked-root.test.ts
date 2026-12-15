import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import { type Fixture, loadFixture } from './test-utils.ts';

/**
 * Regression test for CSS missing from built pages when the project root is a symlink.
 *
 * Vite resolves module ids to real paths, while `config.root` keeps the path the project was
 * started from. The build looked pages up by `config.root`-based ids, so with a symlinked (or, on
 * Windows, junctioned) root no page matched its CSS and every page was built without styles.
 */
const realRoot = fileURLToPath(new URL('./fixtures/css-symlinked-root/', import.meta.url));

describe('CSS in a build with a symlinked project root', () => {
	let fixture: Fixture;
	let tmpDir: string;
	let linkedRoot: string;
	let styles: string;

	before(async () => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-symlinked-root-'));
		linkedRoot = path.join(tmpDir, 'linked-root');
		// A "junction" works on Windows without admin rights; the type is ignored elsewhere.
		fs.symlinkSync(realRoot, linkedRoot, 'junction');

		fixture = await loadFixture({ root: linkedRoot });
		await fixture.build();
		const $ = cheerio.load(await fixture.readFile('/index.html'));
		// The CSS is small enough for Astro to inline it by default.
		styles = $('style').text().replace(/\s/g, '');
	});

	after(async () => {
		await fixture?.clean();
		// Remove the link before its directory so the fixture it points to is never touched.
		if (linkedRoot) fs.unlinkSync(linkedRoot);
		if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
	});

	it('includes the scoped component CSS in the page', () => {
		assert.match(styles, /color:#123456/);
	});

	it('includes the global CSS in the page', () => {
		assert.match(styles, /background:#abcdef/);
	});
});
