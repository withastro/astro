import assert from 'node:assert';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { CheckResult } from '../../dist/check.js';
import { AstroCheck, DiagnosticSeverity } from '../../dist/check.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);
const checkFixtureDir = path.resolve(__dirname, 'fixture');

describe('AstroCheck', async () => {
	let checker: AstroCheck;
	let result: CheckResult;

	before(async () => {
		checker = new AstroCheck(
			checkFixtureDir,
			require.resolve('typescript/lib/typescript.js'),
			undefined,
		);
		result = await checker.lint({});
	});

	it('Can check files and return errors', async () => {
		assert.notStrictEqual(result, undefined);
		assert.strictEqual(result.fileResult.length, 4);
	});

	it("Returns the file's URL", async () => {
		assert.notStrictEqual(result.fileResult[0].fileUrl, undefined);
		assert.strictEqual(result.fileResult[0].fileUrl instanceof URL, true);
	});

	it("Returns the file's content", async () => {
		assert.notStrictEqual(result.fileResult[0].fileContent, undefined);
		assert.deepStrictEqual(
			result.fileResult[0].fileContent,
			`---${os.EOL}console.log(doesntExist);${os.EOL}---${os.EOL}`,
		);
	});

	it('Can return the total amount of errors, warnings and hints', async () => {
		assert.strictEqual(result.errors, 2);
		assert.strictEqual(result.warnings, 1);
		assert.strictEqual(result.hints, 1);
	});

	it('Can return the total amount of files checked', async () => {
		assert.strictEqual(result.fileChecked, 6);
	});

	it('Can return the status of the check', async () => {
		assert.strictEqual(result.status, 'completed');
	});
});

describe('AstroCheck with project references', async () => {
	let checker: AstroCheck;
	let result: CheckResult;

	const referencesFixtureDir = path.resolve(__dirname, 'fixture-references');

	before(async () => {
		checker = new AstroCheck(
			referencesFixtureDir,
			require.resolve('typescript/lib/typescript.js'),
			undefined,
		);
		result = await checker.lint({});
	});

	it('Finds files from referenced projects', async () => {
		assert.strictEqual(result.fileChecked, 2);
	});

	it('Reports errors from referenced projects', async () => {
		assert.strictEqual(result.errors, 2);
	});

	it('Includes .astro files from referenced projects', async () => {
		const rootFileNames = checker.linter.getRootFileNames();
		assert.ok(
			rootFileNames.some((fileName) => fileName.endsWith('hasError.astro')),
			'Expected the referenced project file list to include the .astro file',
		);
	});
});

describe('AstroCheck with an incompatible TypeScript', () => {
	it('Fails with an actionable error when the TypeScript module lacks the programmatic API', () => {
		// The TypeScript 7 native compiler only exposes `version`/`versionMajorMinor`,
		// not `ts.sys` / `ts.findConfigFile`. Without the guard this crashes later with
		// an opaque `Cannot read properties of undefined (reading 'fileExists')`.
		const ts7StubPath = require.resolve('./ts7-native-stub.cjs');

		assert.throws(
			() => new AstroCheck(checkFixtureDir, ts7StubPath, undefined),
			(error: unknown) => {
				assert.ok(error instanceof Error);
				assert.match(error.message, /does not expose the programmatic API/);
				assert.match(error.message, /found 7\.0\.2/);
				return true;
			},
		);
	});
});

describe('AstroCheck cancellation polling', () => {
	it("Skips @volar/language-service's cancellation polling sleep while checking", async () => {
		const volarCommon = createRequire(require.resolve('@volar/kit'))(
			'@volar/language-service/lib/utils/common.js',
		);
		const originalSleep = volarCommon.sleep;
		let sleepCalls = 0;
		const countingSleep = (ms: number) => {
			sleepCalls++;
			return originalSleep(ms);
		};
		volarCommon.sleep = countingSleep;
		try {
			const checker = new AstroCheck(
				checkFixtureDir,
				require.resolve('typescript/lib/typescript.js'),
				undefined,
			);
			const result = await checker.lint({});
			assert.ok(result.fileChecked > 0);
			assert.strictEqual(sleepCalls, 0);
			assert.strictEqual(volarCommon.sleep, countingSleep);
		} finally {
			volarCommon.sleep = originalSleep;
		}
	});
});

describe('AstroCheck without a tsconfig', async () => {
	let result: CheckResult;

	before(async () => {
		// Created outside the monorepo so `ts.findConfigFile` can't pick up a parent tsconfig.
		const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'astro-check-inferred-'));
		fs.mkdirSync(path.join(projectDir, '.astro'));
		fs.writeFileSync(
			path.join(projectDir, '.astro/types.d.ts'),
			'declare const generatedValue: string;\n',
		);
		fs.mkdirSync(path.join(projectDir, 'node_modules/exports-only'), { recursive: true });
		fs.writeFileSync(
			path.join(projectDir, 'node_modules/exports-only/package.json'),
			JSON.stringify({ name: 'exports-only', exports: { './sub': './sub.d.ts' } }),
		);
		fs.writeFileSync(
			path.join(projectDir, 'node_modules/exports-only/sub.d.ts'),
			'export declare const subValue: string;\n',
		);
		fs.writeFileSync(
			path.join(projectDir, 'index.astro'),
			[
				'---',
				"import { subValue } from 'exports-only/sub';",
				'const a: number = generatedValue;',
				'const b: number = subValue;',
				'---',
				'',
			].join('\n'),
		);

		const checker = new AstroCheck(
			projectDir,
			require.resolve('typescript/lib/typescript.js'),
			undefined,
		);
		result = await checker.lint({});
		fs.rmSync(projectDir, { recursive: true, force: true });
	});

	it('Loads the generated .astro/types.d.ts and resolves package exports', async () => {
		const codes = result.fileResult
			.flatMap((file) => file.errors)
			.filter((diagnostic) => diagnostic.severity === DiagnosticSeverity.Error)
			.map((diagnostic) => diagnostic.code)
			.sort();
		// Both assignments are type errors (ts(2322)), not unresolved names/modules (ts(2304)/ts(2307)).
		assert.deepStrictEqual(codes, [2322, 2322]);
	});
});
