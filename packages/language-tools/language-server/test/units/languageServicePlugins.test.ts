import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import ts from 'typescript';
import { getLanguageServicePlugins } from '../../dist/languageServerPlugin.js';

function pluginNames(initializationOptions?: Record<string, unknown>) {
	const plugins = getLanguageServicePlugins(
		{} as any,
		ts,
		{ reload() {}, configs: [] } as any,
		{ initializationOptions } as any,
	);

	return plugins.map((plugin) => plugin.name).filter((name): name is string => Boolean(name));
}

function hasTypeScriptPlugins(names: string[]) {
	return names.some((name) => name.includes('typescript'));
}

describe('getLanguageServicePlugins', () => {
	it('provides TypeScript support by default', () => {
		assert.equal(hasTypeScriptPlugins(pluginNames()), true);
		assert.equal(
			hasTypeScriptPlugins(pluginNames({ typescriptHandledByContentMapper: false })),
			true,
		);
	});

	it('leaves TypeScript support to the content mapper when the client says TypeScript handles Astro files', () => {
		assert.equal(
			hasTypeScriptPlugins(pluginNames({ typescriptHandledByContentMapper: true })),
			false,
		);
	});

	it('keeps the Astro-native plugins in both modes', () => {
		for (const typescriptHandledByContentMapper of [false, true]) {
			const names = pluginNames({ typescriptHandledByContentMapper });

			for (const expected of ['html', 'css', 'emmet', 'prettier', 'yaml']) {
				assert.ok(
					names.some((name) => name.includes(expected)),
					`expected a ${expected} plugin with typescriptHandledByContentMapper=${typescriptHandledByContentMapper} in ${names.join(', ')}`,
				);
			}
		}
	});
});
