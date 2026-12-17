import assert from 'node:assert';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { CheckResult } from '../../dist/check.js';
import { AstroCheck } from '../../dist/check.js';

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

	it('Finds nested project files but skips Vue and Svelte when linting', () => {
		assert.deepStrictEqual(
			checker.linter
				.getRootFileNames()
				.map((file) => path.basename(file))
				.sort(),
			['Component.svelte', 'Component.vue', 'frameworks.astro', 'hasError.astro', 'hasError.ts'],
		);
		assert.strictEqual(result.fileChecked, 3);
	});

	it('Reports Astro and TypeScript errors from referenced projects', () => {
		assert.strictEqual(result.errors, 2);
		assert.deepStrictEqual(
			Object.fromEntries(
				result.fileResult.map(({ fileUrl, errors }) => [
					path.basename(fileURLToPath(fileUrl)),
					errors.map((error) => error.code),
				]),
			),
			{ 'hasError.astro': [2304], 'hasError.ts': [2322] },
		);
	});

	it('Can cancel while checking referenced projects', async () => {
		let checked = 0;
		const cancelled = await checker.lint({ cancel: () => checked++ > 0 });
		assert.strictEqual(cancelled.status, 'cancelled');
		assert.strictEqual(cancelled.fileChecked, 1);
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
