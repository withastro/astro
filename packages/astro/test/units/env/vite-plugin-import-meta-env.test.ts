import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { ResolvedConfig } from 'vite';
import { importMetaEnv } from '../../../dist/env/vite-plugin-import-meta-env.js';
import { createFixture } from '../test-utils.ts';

describe('astro:vite-plugin-env', () => {
	let fixture: Awaited<ReturnType<typeof createFixture>>;

	before(async () => {
		fixture = await createFixture({
			'tsconfig.json': JSON.stringify({ extends: 'unresolvable-package/tsconfig.json' }),
			'src/pages/index.astro': '',
		});
	});

	after(async () => {
		await fixture.rm();
	});

	it('replaces import.meta.env in build without loading tsconfig files', async () => {
		const plugin: any = importMetaEnv({
			envLoader: { getPrivateEnv: () => ({ SECRET: '"secret"' }) } as any,
		});
		plugin.config({}, { command: 'build' });
		plugin.configResolved({
			command: 'build',
			build: { sourcemap: false },
			plugins: [],
			assetsInclude: () => false,
		} as unknown as ResolvedConfig);

		const id = path.join(fixture.path, 'src/pages/index.astro');
		const result = await plugin.transform.handler.call(
			{ environment: { name: 'ssr' } },
			'const env = import.meta.env;\nconst secret = import.meta.env.SECRET;\n',
			id,
		);

		assert.match(result.code, /Object\.assign\(import\.meta\.env/);
		assert.match(result.code, /const secret = "secret"/);
	});

	it('preserves `$` replacement patterns in env values when reading the import.meta.env object', async () => {
		const value = "a$$b$&c$`d$'e";
		const plugin: any = importMetaEnv({
			envLoader: { getPrivateEnv: () => ({ SECRET: JSON.stringify(value) }) } as any,
		});
		plugin.config({}, { command: 'build' });
		plugin.configResolved({
			command: 'build',
			build: { sourcemap: false },
			plugins: [],
			assetsInclude: () => false,
		} as unknown as ResolvedConfig);

		const id = path.join(fixture.path, 'src/pages/index.astro');
		const result = await plugin.transform.handler.call(
			{ environment: { name: 'ssr' } },
			'const { SECRET } = import.meta.env;\n',
			id,
		);

		assert.ok(result.code.includes(`SECRET:${JSON.stringify(value)}`), result.code);
	});

	/**
	 * @see https://github.com/withastro/astro/issues/19140
	 */
	it('only inlines private env vars referenced as whole names when reading the import.meta.env object', async () => {
		const plugin: any = importMetaEnv({
			envLoader: {
				getPrivateEnv: () => ({ AUTH: '"au1"', CI: '"true"', _: '"/bin/pnpm"', SECRET: '"s"' }),
			} as any,
		});
		plugin.config({}, { command: 'build' });
		plugin.configResolved({
			command: 'build',
			build: { sourcemap: false },
			plugins: [],
			assetsInclude: () => false,
		} as unknown as ResolvedConfig);

		const id = path.join(fixture.path, 'src/pages/index.astro');
		const result = await plugin.transform.handler.call(
			{ environment: { name: 'ssr' } },
			"const { SECRET } = import.meta.env;\nconst codes = ['UNAUTHORIZED', 'INSUFFICIENT_STORAGE'];\n",
			id,
		);

		assert.ok(result.code.includes('SECRET:"s"'), result.code);
		assert.ok(!result.code.includes('AUTH:'), result.code);
		assert.ok(!result.code.includes('CI:'), result.code);
		assert.ok(!result.code.includes('_:'), result.code);
	});
});
