import assert from 'node:assert/strict';
import { sep } from 'node:path';
import { it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createFixture, SpyLogger } from 'astro/_internal/test/units/test-utils';
import { copyDependenciesToFunction } from '../../dist/lib/nft.js';

it('copies non-JavaScript dependencies and warns once for invalid JavaScript', async (t) => {
	const fixture = await createFixture({
		'entry.mjs': `import 'site'; import './icon.svg'; import './broken.cjs';`,
		'node_modules/site/package.json': '{"main":"index.html"}',
		'node_modules/site/index.html': '<html></html>',
		'icon.svg': '<svg/>',
		'broken.cjs': 'const = ;',
	});
	t.after(() => fixture.rm());
	const root = pathToFileURL(fixture.path + sep);
	const logger = new SpyLogger();
	await copyDependenciesToFunction(
		{
			entry: new URL('entry.mjs', root),
			outDir: new URL('out/', root),
			includeFiles: [],
			excludeFiles: [],
			root,
			logger: logger.forkIntegrationLogger('netlify'),
		},
		{},
	);

	assert.equal(await fixture.readFile('out/node_modules/site/index.html', 'utf8'), '<html></html>');
	assert.equal(await fixture.readFile('out/icon.svg', 'utf8'), '<svg/>');
	assert.equal(await fixture.readFile('out/broken.cjs', 'utf8'), 'const = ;');
	const warnings = logger.logs.filter(({ level }) => level === 'warn');
	assert.equal(warnings.length, 1);
	assert.match(warnings[0].message, /broken\.cjs/);
});
