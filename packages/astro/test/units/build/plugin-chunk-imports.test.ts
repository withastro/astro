import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pluginChunkImports } from '../../../dist/core/build/plugins/plugin-chunk-imports.js';

type ResolveDependencies = (
	filename: string,
	deps: string[],
	context: { hostId: string; hostType: 'html' | 'js' },
) => string[];

function runConfigEnvironment(name: string, build: Record<string, unknown> = {}) {
	const plugin = pluginChunkImports({
		settings: {
			adapter: { client: { assetQueryParams: new URLSearchParams({ dpl: 'test-deploy-id' }) } },
		},
	} as any)!;
	const configEnvironment = plugin.configEnvironment as (
		name: string,
		config: { build: Record<string, unknown> },
	) => { build: { modulePreload: { resolveDependencies: ResolveDependencies } } } | undefined;
	return configEnvironment(name, { build });
}

const context = { hostId: '_astro/Island.js', hostType: 'js' as const };

describe('pluginChunkImports', () => {
	it('appends assetQueryParams to module preload dependencies', () => {
		const result = runConfigEnvironment('client', { modulePreload: { polyfill: false } });
		const deps = result!.build.modulePreload.resolveDependencies(
			'_astro/Island.js',
			['_astro/Lazy.js', '_astro/react.js?v=1'],
			context,
		);
		assert.deepEqual(deps, [
			'_astro/Lazy.js?dpl=test-deploy-id',
			'_astro/react.js?v=1&dpl=test-deploy-id',
		]);
	});

	it('applies assetQueryParams to the output of a user resolveDependencies', () => {
		const result = runConfigEnvironment('client', {
			modulePreload: { resolveDependencies: (_file: string, deps: string[]) => deps.slice(1) },
		});
		const deps = result!.build.modulePreload.resolveDependencies(
			'_astro/Island.js',
			['_astro/Lazy.js', '_astro/react.js'],
			context,
		);
		assert.deepEqual(deps, ['_astro/react.js?dpl=test-deploy-id']);
	});

	it('does not configure module preload when it is disabled', () => {
		assert.equal(runConfigEnvironment('client', { modulePreload: false }), undefined);
	});

	it('does not configure non-client environments', () => {
		assert.equal(runConfigEnvironment('ssr'), undefined);
	});
});
