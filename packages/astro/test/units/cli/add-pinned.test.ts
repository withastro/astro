import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	getPinnedDependencies,
	parseIntegrationName,
	resolveInstallCommand,
} from '../../../dist/cli/add/index.js';

describe('astro add pinned dependencies', () => {
	const integrations = [
		{
			dependencies: [
				['@astrojs/react', '^5.0.0', true],
				['react', '^18.0.0 || ^19.0.0'],
				['react-dom', '^18.0.0 || ^19.0.0'],
			] as [string, string, boolean?][],
		},
		{
			dependencies: [
				['@astrojs/cloudflare', '^15.0.1', true],
				['cf', '^1.4.0', true],
			] as [string, string, boolean?][],
		},
		{
			dependencies: [
				['@tailwindcss/vite', '^4.0.0'],
				['tailwindcss', '^4.0.0'],
			] as [string, string, boolean?][],
		},
	];

	it('keeps an exactly pinned integration', () => {
		const pinned = getPinnedDependencies(integrations, {
			dependencies: { '@astrojs/cloudflare': '15.0.1' },
		});
		assert.deepEqual([...pinned], ['@astrojs/cloudflare']);
	});

	it('keeps exact pins in devDependencies', () => {
		const pinned = getPinnedDependencies(integrations, {
			devDependencies: { cf: '1.2.0' },
		});
		assert.deepEqual([...pinned], ['cf']);
	});

	it('reinstalls dependencies declared with a range', () => {
		const pinned = getPinnedDependencies(integrations, {
			dependencies: { '@astrojs/cloudflare': '^15.0.0', '@astrojs/react': 'latest' },
		});
		assert.deepEqual([...pinned], []);
	});

	it('keeps a pinned peer dependency only when it satisfies the peer range', () => {
		const pinned = getPinnedDependencies(integrations, {
			dependencies: { react: '19.1.0', 'react-dom': '17.0.2' },
		});
		assert.deepEqual([...pinned], ['react']);
	});

	it('reinstalls a pinned dependency that does not satisfy a required range', () => {
		const pinned = getPinnedDependencies(integrations, {
			devDependencies: { tailwindcss: '3.4.17' },
		});
		assert.deepEqual([...pinned], []);
	});

	it('reinstalls a pinned integration outside an explicitly requested version', () => {
		const pinned = getPinnedDependencies([{ dependencies: [['@astrojs/cloudflare', '^16.0.0']] }], {
			dependencies: { '@astrojs/cloudflare': '15.0.1' },
		});
		assert.deepEqual([...pinned], []);
	});

	it('keeps a pinned integration that satisfies an explicitly requested version', () => {
		const pinned = getPinnedDependencies([{ dependencies: [['@astrojs/cloudflare', '^15.0.0']] }], {
			dependencies: { '@astrojs/cloudflare': '15.0.1' },
		});
		assert.deepEqual([...pinned], ['@astrojs/cloudflare']);
	});

	it('treats only a written tag as an explicit version request', () => {
		assert.equal(parseIntegrationName('cloudflare')?.explicitTag, false);
		assert.equal(parseIntegrationName('@astrojs/cloudflare')?.explicitTag, false);
		assert.equal(parseIntegrationName('cloudflare@latest')?.explicitTag, true);
		assert.equal(parseIntegrationName('@astrojs/cloudflare@latest')?.explicitTag, true);
	});

	it('keeps peer pins of an integration kept below its latest release', () => {
		const pinned = getPinnedDependencies(
			[
				{
					dependencies: [
						['@astrojs/svelte', '^8.0.0', true],
						['svelte', '^5.0.0'],
					],
				},
			],
			{ dependencies: { '@astrojs/svelte': '5.7.3', svelte: '4.2.19' } },
		);
		assert.deepEqual([...pinned], ['@astrojs/svelte', 'svelte']);
	});

	it('keeps range-declared peers of an integration kept below its latest release', () => {
		const pinned = getPinnedDependencies(
			[
				{
					dependencies: [
						['@astrojs/react', '^5.0.0', true],
						['react', '^19.0.0'],
						['react-dom', '^19.0.0'],
					],
				},
			],
			{ dependencies: { '@astrojs/react': '3.6.2', react: '^18.2.0' } },
		);
		assert.deepEqual([...pinned], ['@astrojs/react', 'react']);
	});
});

describe('astro add install command', () => {
	it('adds the remaining specifiers', () => {
		assert.deepEqual(resolveInstallCommand('pnpm', ['-D'], ['cf@^1.4.0']), {
			command: 'pnpm',
			args: ['add', '-D'],
			specifiers: ['cf@^1.4.0'],
		});
	});

	it('runs a plain install when every dependency is pinned', () => {
		assert.deepEqual(resolveInstallCommand('pnpm', ['-D'], []), {
			command: 'pnpm',
			args: ['i'],
			specifiers: [],
		});
	});

	it('prefixes deno specifiers with npm:', () => {
		assert.deepEqual(resolveInstallCommand('deno', [], ['cf@^1.4.0'])?.specifiers, [
			'npm:cf@^1.4.0',
		]);
	});
});
