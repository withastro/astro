import assert from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { CheckResult } from '../../dist/check.js';
import { AstroCheck, DiagnosticSeverity } from '../../dist/check.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);
const checkFixtureDir = path.resolve(__dirname, 'fixture');

describe('AstroCheck without a tsconfig', () => {
	let workspacePath: string;
	let checker: AstroCheck;

	before(() => {
		workspacePath = mkdtempSync(path.join(os.tmpdir(), 'astro-check-inferred-'));
		const files = {
			'.astro/types.d.ts': '/// <reference path="./content.d.ts" />',
			'.astro/content.d.ts': `declare module 'astro:content' {
				export function getCollection(collection: 'posts'): Promise<{
					data: import('collection-schema/posts').Post;
				}[]>;
			}`,
			'node_modules/collection-schema/package.json': JSON.stringify({
				name: 'collection-schema',
				exports: { './posts': './types/posts.d.ts' },
			}),
			'node_modules/collection-schema/types/posts.d.ts': 'export interface Post { title: string; }',
			'valid.astro': `---
import { getCollection } from 'astro:content';
const posts = await getCollection('posts');
const titles: string[] = posts.map((p) => p.data.title);
---
{titles}`,
			'invalid.astro': `---
import { getCollection } from 'astro:content';
await getCollection('nonexistent-collection');
const posts = await getCollection('posts');
const bad: number = posts[0].data.title;
---
{bad}`,
		};
		for (const [fileName, content] of Object.entries(files)) {
			const filePath = path.join(workspacePath, fileName);
			mkdirSync(path.dirname(filePath), { recursive: true });
			writeFileSync(filePath, content);
		}
		checker = new AstroCheck(
			workspacePath,
			require.resolve('typescript/lib/typescript.js'),
			undefined,
		);
	});

	after(() => rmSync(workspacePath, { recursive: true, force: true }));

	it('Checks valid content collection usage without errors', async () => {
		const result = await checker.lint({ fileNames: [path.join(workspacePath, 'valid.astro')] });
		assert.strictEqual(result.errors, 0);
	});

	it('Reports invalid collection names and schema types resolved through package exports', async () => {
		const result = await checker.lint({ fileNames: [path.join(workspacePath, 'invalid.astro')] });
		const errorCodes = result.fileResult.flatMap((file) =>
			file.errors
				.filter((error) => error.severity === DiagnosticSeverity.Error)
				.map((error) => error.code),
		);
		assert.deepStrictEqual(errorCodes.sort(), [2322, 2345]);
	});

	it('Checks projects without generated types', async (t) => {
		const root = mkdtempSync(path.join(os.tmpdir(), 'astro-check-no-types-'));
		t.after(() => rmSync(root, { recursive: true, force: true }));
		writeFileSync(
			path.join(root, 'index.astro'),
			'---\nconst value: number = "text";\n---\n{value}',
		);
		const localChecker = new AstroCheck(
			root,
			require.resolve('typescript/lib/typescript.js'),
			undefined,
		);
		const result = await localChecker.lint({});
		assert.strictEqual(result.errors, 1);
		assert.strictEqual(result.fileResult[0].errors[0].code, 2322);
	});
});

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
