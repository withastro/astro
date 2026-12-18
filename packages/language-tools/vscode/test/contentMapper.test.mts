import 'mocha';
import assert from 'node:assert';
import mapperPackage from '@astrojs/ts-content-mapper/package.json' with { type: 'json' };
import vscode from 'vscode';
import {
	CONTRIBUTOR_ID,
	registerContentMapper,
	type TypeScriptExtensionApi,
} from '../src/contentMapper.js';

function fakeTypeScriptExtension() {
	const registrations: { contributorId: string; contributions: unknown }[] = [];
	const listeners = new Set<(sdk: { isCurrent(): boolean }) => unknown>();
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
		/** Simulates TypeScript 7 (re)starting its language server. */
		initialize(sdk: { isCurrent(): boolean }) {
			for (const listener of listeners) listener(sdk);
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

	test('reports TypeScript as handling .astro files only while its server runs', () => {
		const typescript = fakeTypeScriptExtension();
		let changes = 0;
		const registration = registerContentMapper(typescript.api, {
			mapperPath,
			onDidChange: () => changes++,
		});

		assert.strictEqual(registration.typescriptHandlesAstroFiles(), false);

		let running = true;
		typescript.initialize({ isCurrent: () => running });
		assert.strictEqual(changes, 1);
		assert.strictEqual(registration.typescriptHandlesAstroFiles(), true);

		running = false;
		assert.strictEqual(registration.typescriptHandlesAstroFiles(), false);

		registration.dispose();
	});

	test('reports TypeScript as not handling .astro files when content mappers are disabled', () => {
		const typescript = fakeTypeScriptExtension();
		let enabled = false;
		const registration = registerContentMapper(typescript.api, {
			mapperPath,
			onDidChange() {},
			contentMappersEnabled: () => enabled,
		});
		typescript.initialize({ isCurrent: () => true });

		assert.strictEqual(registration.typescriptHandlesAstroFiles(), false);
		enabled = true;
		assert.strictEqual(registration.typescriptHandlesAstroFiles(), true);

		registration.dispose();
	});

	test('checks again after TypeScript settings change', async function () {
		this.timeout(10000);
		const typescript = fakeTypeScriptExtension();
		let changes = 0;
		const registration = registerContentMapper(typescript.api, {
			mapperPath,
			onDidChange: () => changes++,
		});
		const config = vscode.workspace.getConfiguration('typescript');
		const previous = config.inspect<boolean>('experimental.useTsgo')?.globalValue;

		try {
			await config.update('experimental.useTsgo', !previous, vscode.ConfigurationTarget.Global);
			assert.strictEqual(changes, 0, 'waits for TypeScript to apply the change');
			await new Promise((resolve) => setTimeout(resolve, 1500));
			assert.strictEqual(changes, 1);
		} finally {
			registration.dispose();
			await config.update('experimental.useTsgo', previous, vscode.ConfigurationTarget.Global);
		}
	});
});
