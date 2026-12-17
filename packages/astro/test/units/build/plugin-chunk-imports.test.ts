import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { EnvironmentOptions, Plugin } from 'vite';
import { ASTRO_VITE_ENVIRONMENT_NAMES } from '../../../dist/core/constants.js';
import { pluginChunkImports } from '../../../dist/core/build/plugins/plugin-chunk-imports.js';
import type { StaticBuildOptionsInput } from '../../../dist/core/build/types.js';

function createBuildOptions(assetQueryParams?: URLSearchParams): StaticBuildOptionsInput {
	return {
		settings: {
			adapter: assetQueryParams ? { client: { assetQueryParams } } : undefined,
		},
	} as unknown as StaticBuildOptionsInput;
}

function runConfigEnvironment(
	plugin: Plugin,
	name: string,
	config: EnvironmentOptions = {},
): EnvironmentOptions | undefined {
	const hook = plugin.configEnvironment;
	assert.equal(typeof hook, 'function', 'Expected plugin to define configEnvironment hook');
	const fn = hook as (name: string, config: EnvironmentOptions) => EnvironmentOptions | undefined;
	return fn(name, config);
}

describe('pluginChunkImports', () => {
	it('returns undefined when assetQueryParams is absent or empty', () => {
		assert.equal(pluginChunkImports(createBuildOptions()), undefined);
		assert.equal(pluginChunkImports(createBuildOptions(new URLSearchParams())), undefined);
	});

	it('appends assetQueryParams to client modulePreload dependencies', () => {
		const plugin = pluginChunkImports(
			createBuildOptions(new URLSearchParams({ dpl: 'dpl_test123' })),
		);
		assert.ok(plugin);

		const result = runConfigEnvironment(plugin, ASTRO_VITE_ENVIRONMENT_NAMES.client, {
			build: { modulePreload: { polyfill: false } },
		});
		const modulePreload = result?.build?.modulePreload;
		assert.ok(typeof modulePreload === 'object' && modulePreload.resolveDependencies);

		const resolved = modulePreload.resolveDependencies(
			'_astro/Lazy.js',
			['_astro/Lazy.js', '_astro/shared.js?v=1'],
			{ hostId: '_astro/Island.js', hostType: 'js' },
		);

		assert.deepEqual(resolved, [
			'_astro/Lazy.js?dpl=dpl_test123',
			'_astro/shared.js?v=1&dpl=dpl_test123',
		]);
	});

	it('does not duplicate query params already present on a dependency', () => {
		const plugin = pluginChunkImports(
			createBuildOptions(new URLSearchParams({ dpl: 'dpl_test123', env: 'prod' })),
		);
		assert.ok(plugin);

		const result = runConfigEnvironment(plugin, ASTRO_VITE_ENVIRONMENT_NAMES.client, {});
		const modulePreload = result?.build?.modulePreload;
		assert.ok(typeof modulePreload === 'object' && modulePreload.resolveDependencies);

		const resolved = modulePreload.resolveDependencies(
			'_astro/Lazy.js',
			[
				'_astro/already-both.js?dpl=dpl_test123&env=prod',
				'_astro/already-one.js?dpl=dpl_test123',
				'_astro/plain.js',
			],
			{ hostId: '_astro/Island.js', hostType: 'js' },
		);

		assert.deepEqual(resolved, [
			'_astro/already-both.js?dpl=dpl_test123&env=prod',
			'_astro/already-one.js?dpl=dpl_test123&env=prod',
			'_astro/plain.js?dpl=dpl_test123&env=prod',
		]);
	});

	it('composes with an existing user resolveDependencies callback', () => {
		const plugin = pluginChunkImports(
			createBuildOptions(new URLSearchParams({ dpl: 'dpl_test123' })),
		);
		assert.ok(plugin);

		const calls: Array<{ filename: string; deps: string[]; hostId: string; hostType: string }> = [];
		const result = runConfigEnvironment(plugin, ASTRO_VITE_ENVIRONMENT_NAMES.client, {
			build: {
				modulePreload: {
					polyfill: false,
					resolveDependencies(filename, deps, context) {
						calls.push({ filename, deps, hostId: context.hostId, hostType: context.hostType });
						return deps.filter((dep) => !dep.includes('skip')).map((dep) => `${dep}?from=user`);
					},
				},
			},
		});

		const modulePreload = result?.build?.modulePreload;
		assert.ok(typeof modulePreload === 'object' && modulePreload.resolveDependencies);

		const resolved = modulePreload.resolveDependencies(
			'_astro/Lazy.js',
			['_astro/keep.js', '_astro/skip.js'],
			{ hostId: '_astro/Island.js', hostType: 'js' },
		);

		assert.deepEqual(calls, [
			{
				filename: '_astro/Lazy.js',
				deps: ['_astro/keep.js', '_astro/skip.js'],
				hostId: '_astro/Island.js',
				hostType: 'js',
			},
		]);
		assert.deepEqual(resolved, ['_astro/keep.js?from=user&dpl=dpl_test123']);
	});

	it('leaves modulePreload untouched when disabled with false', () => {
		const plugin = pluginChunkImports(
			createBuildOptions(new URLSearchParams({ dpl: 'dpl_test123' })),
		);
		assert.ok(plugin);

		const result = runConfigEnvironment(plugin, ASTRO_VITE_ENVIRONMENT_NAMES.client, {
			build: { modulePreload: false },
		});
		assert.equal(result, undefined);
	});

	it('ignores non-client environments', () => {
		const plugin = pluginChunkImports(
			createBuildOptions(new URLSearchParams({ dpl: 'dpl_test123' })),
		);
		assert.ok(plugin);

		assert.equal(runConfigEnvironment(plugin, ASTRO_VITE_ENVIRONMENT_NAMES.ssr, {}), undefined);
		assert.equal(
			runConfigEnvironment(plugin, ASTRO_VITE_ENVIRONMENT_NAMES.prerender, {}),
			undefined,
		);
	});
});
