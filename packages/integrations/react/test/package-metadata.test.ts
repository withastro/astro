import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8'));

test.describe('@astrojs/react package metadata', () => {
	// The renderer's `optimizeDeps`, `dedupe` and `noExternal` fields are only applied by
	// astro 7.4.9 and later. Older versions leave `react-dom/client` unbundled in dev, which
	// breaks hydration, so the peer range has to keep package managers from installing them.
	test('requires astro 7.4.9 or later as a peer dependency', () => {
		assert.equal(pkg.peerDependencies?.astro, '^7.4.9');
	});
});
