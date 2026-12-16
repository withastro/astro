import assert from 'node:assert/strict';
import { it } from 'node:test';
import { pluginChunkImports } from '../../../dist/core/build/plugins/plugin-chunk-imports.js';
import { createStaticBuildOptions } from './test-helpers.ts';

it('adds query parameters only to statically known chunk paths', async () => {
	const options = await createStaticBuildOptions({
		adapter: { client: { assetQueryParams: new URLSearchParams({ dpl: 'test' }) } },
	});
	const plugin = pluginChunkImports(options) as any;
	const chunk = {
		type: 'chunk',
		code: 'import "./a.js";import("../b.mjs");import(`./c.js`);import(`./${name}.js`)',
	};
	await plugin.generateBundle({}, { 'entry.js': chunk });
	assert.equal(
		chunk.code,
		'import "./a.js?dpl=test";import("../b.mjs?dpl=test");import(`./c.js?dpl=test`);import(`./${name}.js`)',
	);
});
