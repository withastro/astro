import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { after, before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { copyFilesToFolder } from '../dist/fs.js';

describe('copyFilesToFolder', () => {
	let tmp: string;

	before(async () => {
		tmp = await fs.realpath(await fs.mkdtemp(nodePath.join(tmpdir(), 'astro-copy-files-')));
	});

	after(async () => {
		await fs.rm(tmp, { recursive: true, force: true });
	});

	it('uses a real common ancestor for sibling folders that share a name prefix', async () => {
		const appFile = nodePath.join(tmp, 'src', 'app', 'entry.mjs');
		const libFile = nodePath.join(tmp, 'src', 'app-lib', 'index.mjs');
		await fs.mkdir(nodePath.dirname(appFile), { recursive: true });
		await fs.mkdir(nodePath.dirname(libFile), { recursive: true });
		await fs.writeFile(appFile, 'export {};');
		await fs.writeFile(libFile, 'export {};');

		const outDir = nodePath.join(tmp, 'out', 'function');
		const commonAncestor = await copyFilesToFolder(
			[pathToFileURL(appFile), pathToFileURL(libFile)],
			pathToFileURL(outDir + nodePath.sep),
		);

		assert.equal(commonAncestor, nodePath.join(tmp, 'src'));
		assert.ok(existsSync(nodePath.join(outDir, 'app', 'entry.mjs')));
		assert.ok(existsSync(nodePath.join(outDir, 'app-lib', 'index.mjs')));
		assert.ok(!existsSync(nodePath.join(tmp, 'out', 'app-lib')));
	});
});
