import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getPnpmBuildApproval } from '../../../dist/cli/add/pnpm.js';

const noPnpm = async () => {
	throw new Error('pnpm should not be called');
};

const unsetAllowBuilds = async () => '';

describe('astro add with pnpm', () => {
	it('approves workerd builds via --allow-build with pnpm v11.23+', async () => {
		for (const version of ['11.23.0', '11.28.5', '12.10.1']) {
			const approval = await getPnpmBuildApproval(
				['react', '@astrojs/cloudflare'],
				async () => version,
				unsetAllowBuilds,
			);
			assert.deepEqual(approval.flags, ['--allow-build=workerd'], version);
			assert.equal(approval.approve, undefined, version);
		}
	});

	describe('pnpm v11.23+', () => {
		const getFlags = async (runPnpm: (args: string[]) => Promise<string>) => {
			const approval = await getPnpmBuildApproval(
				['@astrojs/cloudflare'],
				async () => '11.29.1',
				runPnpm,
			);
			return approval.flags;
		};

		it('leaves out packages the project already allows or denies', async () => {
			assert.deepEqual(await getFlags(async () => '{"esbuild":true,"workerd":false}'), []);
			assert.deepEqual(await getFlags(async () => '{"workerd":true}'), []);
		});

		it('approves packages without a choice in allowBuilds', async () => {
			for (const output of [
				'undefined\n',
				'{"esbuild":true,"sharp":false}',
				'{"workerd":"set this to true or false"}',
			]) {
				assert.deepEqual(await getFlags(async () => output), ['--allow-build=workerd'], output);
			}
		});

		it('reads allowBuilds from the current directory outside a pnpm workspace', async () => {
			const flags = await getFlags(async (args) => {
				if (args.includes('--workspace-root')) {
					throw new Error('--workspace-root may only be used inside a workspace');
				}
				return '{"workerd":false}';
			});
			assert.deepEqual(flags, []);
		});

		it('falls back to --allow-build when allowBuilds cannot be read', async () => {
			const failing = async () => {
				throw new Error('unexpected end of the stream');
			};
			assert.deepEqual(await getFlags(failing), ['--allow-build=workerd']);
			assert.deepEqual(await getFlags(async () => 'not json'), ['--allow-build=workerd']);
		});
	});

	it('does not approve builds for pnpm versions before v11 or unknown versions', async () => {
		for (const version of ['10.34.6', '9.15.9', undefined]) {
			const approval = await getPnpmBuildApproval(
				['@astrojs/cloudflare'],
				async () => version,
				noPnpm,
			);
			assert.deepEqual(approval, { flags: [] }, String(version));
		}
	});

	it('does not look up the pnpm version for integrations without build dependencies', async () => {
		const approval = await getPnpmBuildApproval(['react'], noPnpm, noPnpm);
		assert.deepEqual(approval, { flags: [] });
	});

	// pnpm v11.0-v11.22 `--allow-build` replaces the existing `allowBuilds` map instead of merging.
	describe('pnpm v11.0 - v11.22', () => {
		it('merges workerd into the existing allowBuilds config instead of passing --allow-build', async () => {
			const calls: string[][] = [];
			const approval = await getPnpmBuildApproval(
				['@astrojs/cloudflare'],
				async () => '11.5.1',
				async (args) => {
					calls.push(args);
					return args.includes('get') ? '{\n  "esbuild": true,\n  "sharp": false\n}\n' : '';
				},
			);
			assert.deepEqual(approval.flags, []);
			assert.equal(calls.length, 0, 'config is only changed once approve() is called');

			await approval.approve!();
			assert.deepEqual(calls, [
				['--workspace-root', 'config', 'get', 'allowBuilds', '--json'],
				[
					'--workspace-root',
					'config',
					'set',
					'--location',
					'project',
					'allowBuilds',
					'{"esbuild":true,"sharp":false,"workerd":true}',
					'--json',
				],
			]);
		});

		it('falls back to the current directory outside a pnpm workspace', async () => {
			const calls: string[][] = [];
			const approval = await getPnpmBuildApproval(
				['@astrojs/cloudflare'],
				async () => '11.0.0',
				async (args) => {
					calls.push(args);
					if (args.includes('--workspace-root')) {
						throw new Error('--workspace-root may only be used inside a workspace');
					}
					return '';
				},
			);
			await approval.approve!();
			assert.deepEqual(calls.at(-1), [
				'config',
				'set',
				'--location',
				'project',
				'allowBuilds',
				'{"workerd":true}',
				'--json',
			]);
		});

		const getWrittenConfig = async (output: string) => {
			let written: string | undefined;
			const approval = await getPnpmBuildApproval(
				['@astrojs/cloudflare'],
				async () => '11.5.1',
				async (args) => {
					if (args.includes('get')) return output;
					written = args.at(-2);
					return '';
				},
			);
			await approval.approve!();
			return written;
		};

		it('does not change the config when the project already allows or denies workerd', async () => {
			assert.equal(await getWrittenConfig('{"esbuild":true,"workerd":false}'), undefined);
			assert.equal(await getWrittenConfig('{"workerd":true}'), undefined);
		});

		it('approves workerd when the project has no choice for it', async () => {
			for (const output of ['', 'undefined', '[]', '{"workerd":"set this to true or false"}']) {
				assert.equal(await getWrittenConfig(output), '{"workerd":true}', output);
			}
		});

		it('does not overwrite the config when it cannot be parsed', async () => {
			await assert.rejects(getWrittenConfig('not json'));
		});
	});
});
