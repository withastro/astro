import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// `stripInternal` drops `@internal` declarations from the emitted `.d.ts` files.
// If a published declaration still references one, consumers type-checking
// with `skipLibCheck: false` get errors such as TS2304 ("Cannot find name").
const files = [
	'../../dist/types/public/integrations.d.ts',
	'../../dist/core/fetch/fetch-state.d.ts',
	'../../dist/assets/internal.d.ts',
	'../../dist/core/sync/index.d.ts',
].map((file) => fileURLToPath(new URL(file, import.meta.url)));

// Errors that indicate a reference to a declaration missing from the output.
const MISSING_DECLARATION_CODES = new Set([2304, 2305, 2339]);

describe('published declarations', () => {
	it('do not reference declarations removed by stripInternal', () => {
		const program = ts.createProgram(files, {
			module: ts.ModuleKind.NodeNext,
			moduleResolution: ts.ModuleResolutionKind.NodeNext,
			target: ts.ScriptTarget.ESNext,
			strict: true,
			noEmit: true,
			skipLibCheck: false,
			types: [],
		});
		const messages = files.flatMap((file) => {
			// `build:ci` skips declaration emit; without this the test would pass vacuously.
			const source = program.getSourceFile(file);
			assert.ok(source, `Missing declaration ${file}. Run \`pnpm build\` first.`);
			return ts
				.getPreEmitDiagnostics(program, source)
				.filter((diagnostic) => MISSING_DECLARATION_CODES.has(diagnostic.code))
				.map((diagnostic) => {
					const { line } = diagnostic.file!.getLineAndCharacterOfPosition(diagnostic.start!);
					const text = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
					return `${diagnostic.file!.fileName}:${line + 1} TS${diagnostic.code}: ${text}`;
				});
		});
		assert.deepEqual(messages, []);
	});
});
