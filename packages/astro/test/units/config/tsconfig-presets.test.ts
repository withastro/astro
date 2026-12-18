import * as assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseJsonc } from 'jsonc-parser';

const astroRoot = fileURLToPath(new URL('../../../', import.meta.url));
const presetsDir = path.join(astroRoot, 'tsconfigs');
const MAPPER = '@astrojs/ts-content-mapper';

function readJson(file: string): any {
	return parseJsonc(readFileSync(file, 'utf-8'), [], { allowTrailingComma: true });
}

/** Follows the (relative) `extends` chain like TypeScript, returning the file declaring `contentMappers`. */
function findContentMappers(file: string): { file: string; contentMappers: unknown } | undefined {
	const config = readJson(file);
	if (config.contentMappers !== undefined) return { file, contentMappers: config.contentMappers };
	if (typeof config.extends !== 'string') return undefined;
	return findContentMappers(path.resolve(path.dirname(file), config.extends));
}

/** Resolves a package directory from a file, by walking up `node_modules` like TypeScript does. */
function resolvePackageDirectory(from: string, packageName: string): string | undefined {
	for (let dir = path.dirname(from); ; dir = path.dirname(dir)) {
		const candidate = path.join(dir, 'node_modules', packageName);
		if (existsSync(path.join(candidate, 'package.json'))) return candidate;
		if (path.dirname(dir) === dir) return undefined;
	}
}

describe('tsconfig presets', () => {
	for (const preset of ['base', 'strict', 'strictest']) {
		it(`${preset}.json enables the Astro content mapper, declared once in base.json`, () => {
			const found = findContentMappers(path.join(presetsDir, `${preset}.json`));
			assert.ok(found, `${preset}.json does not declare or inherit contentMappers`);
			assert.equal(found.file, path.join(presetsDir, 'base.json'));
			assert.deepEqual(found.contentMappers, [{ package: MAPPER, extensions: ['.astro'] }]);
		});
	}

	it('resolves the content mapper from astro itself, so projects do not need to install it', () => {
		// TypeScript resolves the mapper relative to the config file that declares it.
		assert.ok(readJson(path.join(astroRoot, 'package.json')).dependencies[MAPPER]);
		const packageDirectory = resolvePackageDirectory(path.join(presetsDir, 'base.json'), MAPPER);
		assert.ok(packageDirectory, `${MAPPER} cannot be resolved from astro/tsconfigs`);

		const manifest = readJson(path.join(packageDirectory, 'package.json'));
		assert.equal(manifest.name, MAPPER);
		assert.ok(manifest.typescript.contentMapper.exec.length > 0);
		assert.ok(manifest.typescript.contentMapper.extensions.includes('.astro'));
	});
});
