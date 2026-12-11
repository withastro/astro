import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { hostAstroUsesRootRelativeIds } from '../dist/internal/core/host-astro.js';

const tempDirs: string[] = [];

function createProject(astroVersion?: string): URL {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-astro-'));
	tempDirs.push(dir);
	fs.writeFileSync(path.join(dir, 'package.json'), '{}');
	if (astroVersion) {
		const astroDir = path.join(dir, 'node_modules', 'astro');
		fs.mkdirSync(astroDir, { recursive: true });
		fs.writeFileSync(
			path.join(astroDir, 'package.json'),
			JSON.stringify({ name: 'astro', version: astroVersion }),
		);
	}
	return pathToFileURL(`${dir}/`);
}

after(() => {
	for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

describe('hostAstroUsesRootRelativeIds', () => {
	it('returns false for Astro 7.4.x, whose manifest keys are absolute', () => {
		assert.equal(hostAstroUsesRootRelativeIds(createProject('7.4.13')), false);
	});

	it('returns true for Astro 7.5 and later', () => {
		assert.equal(hostAstroUsesRootRelativeIds(createProject('7.5.0')), true);
		assert.equal(hostAstroUsesRootRelativeIds(createProject('7.12.1')), true);
		assert.equal(hostAstroUsesRootRelativeIds(createProject('8.0.0-beta.1')), true);
	});

	it('returns true when astro cannot be resolved from the root', () => {
		assert.equal(hostAstroUsesRootRelativeIds(createProject()), true);
	});
});
