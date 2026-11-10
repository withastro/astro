import * as assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { resolvePageModuleURL } from '@astrojs/vite-plugin-router/_internal/core/build/static-build.js';

describe('resolvePageModuleURL', () => {
	let tmp: string;
	let realRoot: string;
	let linkedRoot: string;

	before(() => {
		tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'astro-page-url-')));
		realRoot = path.join(tmp, 'project');
		linkedRoot = path.join(tmp, 'linked');
		fs.mkdirSync(path.join(realRoot, 'src/pages'), { recursive: true });
		fs.writeFileSync(path.join(realRoot, 'src/pages/index.astro'), '');
		// A junction on Windows doesn't need elevated permissions.
		fs.symlinkSync(realRoot, linkedRoot, 'junction');
	});

	after(() => {
		fs.rmSync(tmp, { recursive: true, force: true });
	});

	it('resolves a page reached through a symlinked root to its real path', () => {
		const root = pathToFileURL(linkedRoot + path.sep);
		const url = resolvePageModuleURL('src/pages/index.astro', root, false);
		assert.equal(url.href, pathToFileURL(path.join(realRoot, 'src/pages/index.astro')).href);
	});

	it('keeps the symlinked path when preserveSymlinks is enabled', () => {
		const root = pathToFileURL(linkedRoot + path.sep);
		const url = resolvePageModuleURL('src/pages/index.astro', root, true);
		assert.equal(url.href, pathToFileURL(path.join(linkedRoot, 'src/pages/index.astro')).href);
	});

	it('keeps the URL of a component that does not exist on disk', () => {
		const root = pathToFileURL(linkedRoot + path.sep);
		const url = resolvePageModuleURL('src/pages/missing.astro', root, false);
		assert.equal(url.href, new URL('./src/pages/missing.astro', root).href);
	});
});
