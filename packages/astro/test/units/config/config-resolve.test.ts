import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveConfig, resolveRoot } from '../../../dist/core/config/index.js';

describe('resolveConfig', () => {
	it('resolves relative inline root correctly', async () => {
		const { astroConfig } = await resolveConfig(
			{
				configFile: false,
				root: 'relative/path',
			},
			'dev',
		);
		const expectedRoot = path.join(process.cwd(), 'relative/path/');
		assert.equal(fileURLToPath(astroConfig.root), expectedRoot);
	});
});

describe('resolveRoot', () => {
	let tmp: string;
	let site: string;

	before(() => {
		tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'astro-root-')));
		site = path.join(tmp, 'My-Site');
		fs.mkdirSync(site);
	});

	after(() => {
		fs.rmSync(tmp, { recursive: true, force: true });
	});

	it('uses the on-disk casing when the root is typed with another casing', (t) => {
		const typed = path.join(tmp, 'my-site');
		if (!fs.existsSync(typed)) {
			t.skip('case-sensitive filesystem');
			return;
		}
		assert.equal(resolveRoot(typed), site);
	});

	it('resolves a symlinked root to its target', (t) => {
		const link = path.join(tmp, 'link');
		try {
			fs.symlinkSync(site, link, 'junction');
		} catch {
			t.skip('symlinks are not available');
			return;
		}
		assert.equal(resolveRoot(link), site);
	});

	it('keeps a root that does not exist', () => {
		const missing = path.join(tmp, 'missing');
		assert.equal(resolveRoot(missing), missing);
	});
});
