import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it } from 'node:test';
import { deleteUnreferencedImages } from '../../../dist/assets/build/generate.js';
import { defaultLogger } from '../test-utils.ts';

describe('deleteUnreferencedImages', () => {
	it('deletes files only when none of their sources are referenced', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-unreferenced-'));
		fs.mkdirSync(path.join(dir, '_astro'));
		for (const name of ['unused.jpg', 'used.jpg', 'shared.jpg']) {
			fs.writeFileSync(path.join(dir, '_astro', name), '');
		}

		await deleteUnreferencedImages(
			new Map([
				['_astro/unused.jpg', new Set(['/src/unused.jpg'])],
				['_astro/used.jpg', new Set(['/src/used.jpg'])],
				['_astro/shared.jpg', new Set(['/src/a.jpg', '/src/b.jpg'])],
			]),
			new Set(['/src/used.jpg', '/src/b.jpg']),
			pathToFileURL(dir + path.sep),
			defaultLogger,
		);

		assert.deepEqual(fs.readdirSync(path.join(dir, '_astro')).sort(), ['shared.jpg', 'used.jpg']);
		fs.rmSync(dir, { recursive: true, force: true });
	});
});
