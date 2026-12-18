import 'mocha';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mapperPackage from '@astrojs/ts-content-mapper/package.json' with { type: 'json' };
import vscode from 'vscode';
import {
	CONTRIBUTOR_ID,
	type ContentMapperOptions,
	registerContentMapper,
	supportsContentMappers,
	type TypeScriptExtensionApi,
	type TypeScriptSDK,
} from '../src/contentMapper.js';

function fakeTypeScriptExtension() {
	const registrations: { contributorId: string; contributions: unknown }[] = [];
	const listeners = new Set<(sdk: TypeScriptSDK) => unknown>();
	let disposedRegistrations = 0;

	const api: TypeScriptExtensionApi = {
		registerContentMappers(contributorId, contributions) {
			registrations.push({ contributorId, contributions });
			return new vscode.Disposable(() => disposedRegistrations++);
		},
		onLanguageServerInitialized(listener) {
			listeners.add(listener);
			return new vscode.Disposable(() => listeners.delete(listener));
		},
	};

	return {
		api,
		registrations,
		get disposedRegistrations() {
			return disposedRegistrations;
		},
		initialize(current: TypeScriptSDK) {
			for (const listener of listeners) listener(current);
		},
	};
}

suite('TypeScript 7 content mapper', () => {
	const mapperPath = '/extension/dist/contentMapper/server.js';

	test('registers the bundled mapper for .astro files in inferred projects', () => {
		const typescript = fakeTypeScriptExtension();
		const registration = registerContentMapper(typescript.api, { mapperPath, onDidChange() {} });

		assert.deepStrictEqual(typescript.registrations, [
			{
				contributorId: CONTRIBUTOR_ID,
				contributions: [
					{
						extensions: ['.astro'],
						inferredProjectContribution: {
							manifest: {
								name: mapperPackage.name,
								version: mapperPackage.version,
								exec: ['node', mapperPath],
							},
						},
					},
				],
			},
		]);

		registration.dispose();
		assert.strictEqual(typescript.disposedRegistrations, 1);
	});

	function sdk(version: string, isCurrent = () => true): TypeScriptSDK {
		return { version, isCurrent };
	}

	function watch(
		typescript: ReturnType<typeof fakeTypeScriptExtension>,
		options: Partial<ContentMapperOptions> = {},
	) {
		const changes: boolean[] = [];
		const registration = registerContentMapper(typescript.api, {
			mapperPath,
			onDidChange: (handled) => changes.push(handled),
			...options,
		});
		return { changes, registration };
	}

	test('reports TypeScript as handling .astro files once a 7.1 server runs', () => {
		const typescript = fakeTypeScriptExtension();
		const { changes, registration } = watch(typescript);

		assert.deepStrictEqual(changes, []);
		typescript.initialize(sdk('7.1.2'));
		assert.deepStrictEqual(changes, [true]);
		typescript.initialize(sdk('7.1.2'));
		assert.deepStrictEqual(changes, [true], 'only reports changes');

		registration.dispose();
	});

	test('reports TypeScript as not handling .astro files on a 7.0 server', () => {
		const typescript = fakeTypeScriptExtension();
		const { changes, registration } = watch(typescript);

		typescript.initialize(sdk('7.0.2'));
		assert.deepStrictEqual(changes, []);
		typescript.initialize(sdk('7.2.0-dev.20270101.1'));
		typescript.initialize(sdk('7.0.2'));
		assert.deepStrictEqual(changes, [true, false]);

		registration.dispose();
	});

	test('reads the version from the package when the server does not report one', () => {
		const packageJsonPath = path.join(os.tmpdir(), `astro-ts-version-${process.pid}.json`);
		fs.writeFileSync(packageJsonPath, JSON.stringify({ version: '7.0.2' }));
		try {
			assert.strictEqual(
				supportsContentMappers({ version: 'unknown', packageJsonPath, isCurrent: () => true }),
				false,
			);
			fs.writeFileSync(packageJsonPath, JSON.stringify({ version: '7.1.2' }));
			assert.strictEqual(
				supportsContentMappers({ version: 'unknown', packageJsonPath, isCurrent: () => true }),
				true,
			);
			assert.strictEqual(supportsContentMappers(sdk('local')), true);
		} finally {
			fs.rmSync(packageJsonPath);
		}
	});

	test('reports TypeScript as not handling .astro files when content mappers are disabled', () => {
		const typescript = fakeTypeScriptExtension();
		let enabled = false;
		const { changes, registration } = watch(typescript, { contentMappersEnabled: () => enabled });

		typescript.initialize(sdk('7.1.2'));
		assert.deepStrictEqual(changes, []);
		enabled = true;
		typescript.initialize(sdk('7.1.2'));
		assert.deepStrictEqual(changes, [true]);

		registration.dispose();
	});

	test('checks again after TypeScript 7 is turned off', async () => {
		const typescript = fakeTypeScriptExtension();
		let running = true;
		const { changes, registration } = watch(typescript, { settleDelay: 0 });
		typescript.initialize(sdk('7.1.2', () => running));

		const config = vscode.workspace.getConfiguration('js/ts');
		const previous = config.inspect<boolean>('experimental.useTsgo')?.globalValue;
		try {
			running = false;
			await config.update('experimental.useTsgo', false, vscode.ConfigurationTarget.Global);
			await new Promise((resolve) => setTimeout(resolve, 50));
			assert.deepStrictEqual(changes, [true, false]);
		} finally {
			registration.dispose();
			await config.update('experimental.useTsgo', previous, vscode.ConfigurationTarget.Global);
		}
	});
});
