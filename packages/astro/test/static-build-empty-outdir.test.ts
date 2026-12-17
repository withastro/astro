import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, describe, it } from 'node:test';
import { loadFixture } from './test-utils.ts';

describe('Static build: emptying the output directory', () => {
	const outDir = new URL('./fixtures/static-build-dir/dist/empty-outdir/', import.meta.url);

	before(async () => {
		fs.rmSync(outDir, { recursive: true, force: true });
		fs.mkdirSync(new URL('./.git/', outDir), { recursive: true });
		fs.writeFileSync(new URL('./.git/HEAD', outDir), 'ref: refs/heads/main\n');
		fs.writeFileSync(new URL('./stale.html', outDir), 'stale');
		// A single-character name, to make sure the skip list is not matched per character.
		fs.writeFileSync(new URL('./g', outDir), 'stale');

		const fixture = await loadFixture({
			root: './fixtures/static-build-dir/',
			outDir: './dist/empty-outdir/',
		});
		await fixture.build();
	});

	it('keeps the .git directory', () => {
		assert.equal(
			fs.readFileSync(new URL('./.git/HEAD', outDir), 'utf-8'),
			'ref: refs/heads/main\n',
		);
	});

	it('removes other stale files', () => {
		assert.equal(fs.existsSync(new URL('./stale.html', outDir)), false);
		assert.equal(fs.existsSync(new URL('./g', outDir)), false);
	});
});
