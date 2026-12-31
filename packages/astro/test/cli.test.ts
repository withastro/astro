import assert from 'node:assert/strict';
import { promises as fs, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { cli, loadFixture, type Fixture } from './test-utils.ts';

describe('astro cli', () => {
	it('astro', async () => {
		const result = await cli().getResult();
		assert.equal(result.exitCode, 0);
	});

	// Flaky test, in CI it exceeds the timeout most of the times
	it.skip('astro check --watch reports errors on modified files', {
		timeout: 35000,
	}, async () => {
		type LogEntry = { type: string; message: string; [key: string]: unknown };
		let messageResolve: (value: LogEntry[]) => void;
		const messagePromise = new Promise<LogEntry[]>((resolve) => {
			messageResolve = resolve;
		});
		const oneErrorContent = 'foobar';

		const fixture: Fixture = await loadFixture({
			root: './fixtures/astro-check-watch/',
			outDir: './dist/cli/',
		});
		const logs: LogEntry[] = [];

		const checkServer: boolean | void = await fixture.check({
			_: [],
			flags: { watch: true },
			logging: {
				level: 'info',
				destination: new Writable({
					objectMode: true,
					write(event, _, callback) {
						logs.push({ ...event, message: stripVTControlCharacters(event.message) });
						if (event.message.includes('1 error')) {
							messageResolve!(logs);
						}
						callback();
					},
				}),
			},
		});
		// @ts-expect-error: `fixture.check()`'s return type is incorrectly typed
		await checkServer.watch();
		const pagePath = join(fileURLToPath(fixture.config.root), 'src/pages/index.astro');
		const pageContent = readFileSync(pagePath, 'utf-8');
		await fs.writeFile(pagePath, oneErrorContent);
		const messages = await messagePromise;
		await fs.writeFile(pagePath, pageContent);
		// @ts-expect-error: `fixture.check()`'s return type is incorrectly typed
		await checkServer.stop();
		const diagnostics = messages.filter(
			(m) => m.type === 'diagnostics' && m.message.includes('Result'),
		);
		assert.equal(diagnostics[0].message.includes('0 errors'), true);
		assert.equal(diagnostics[1].message.includes('1 error'), true);
	});

	it('astro --version', async () => {
		const pkgURL = new URL('../package.json', import.meta.url);
		const pkgVersion = await fs.readFile(pkgURL, 'utf8').then((data) => JSON.parse(data).version);

		const result = await cli('--version').getResult();

		assert.equal(result.stdout.includes(pkgVersion), true);
	});

	it('shows nested preferences with their full keys and values', async () => {
		const root = await fs.mkdtemp(join(tmpdir(), 'astro-preferences-'));
		try {
			await fs.mkdir(join(root, '.astro'));
			await fs.writeFile(
				join(root, '.astro', 'settings.json'),
				JSON.stringify({ devToolbar: { enabled: false } }),
			);

			for (const args of [['get', 'devToolbar'], ['list']]) {
				const result = await cli('preferences', ...args, '--root', root).getResult();
				assert.equal(result.exitCode, 0);
				assert.match(stripVTControlCharacters(result.stdout), /devToolbar\.enabled.*false/);
			}
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('astro check no errors', {
		// type definitions are not generated for ecosystem CI
		skip: !!process.env.ECOSYSTEM_CI,
		timeout: 35000,
	}, async () => {
		const projectRootURL = new URL('./fixtures/astro-check-no-errors/', import.meta.url);
		const result = await cli(
			'check',
			'--root',
			fileURLToPath(projectRootURL),
			'--noSync',
		).getResult();

		assert.equal(result.stdout.includes('0 errors'), true);
	});

	it('astro check has errors', {
		// type definitions are not generated for ecosystem CI
		skip: !!process.env.ECOSYSTEM_CI,
		timeout: 35000,
	}, async () => {
		const projectRootURL = new URL('./fixtures/astro-check-errors/', import.meta.url);
		const result = await cli(
			'check',
			'--root',
			fileURLToPath(projectRootURL),
			'--noSync',
		).getResult();

		assert.equal(result.stdout.includes('1 error'), true);
	});

	// Shipped components are type-checked by users of `@astrojs/ts-content-mapper`: https://github.com/withastro/astro/issues/18471
	it('astro check reports no errors in shipped components under strictest', {
		// type definitions are not generated for ecosystem CI
		skip: !!process.env.ECOSYSTEM_CI,
		timeout: 35000,
	}, async () => {
		const projectRootURL = new URL('./fixtures/astro-check-strictest-components/', import.meta.url);
		const result = await cli(
			'check',
			'--root',
			fileURLToPath(projectRootURL),
			'--noSync',
		).getResult();

		assert.equal(result.stdout.includes('0 errors'), true);
	});

	// https://github.com/withastro/astro/issues/18877
	it('astro check reports no errors in shipped components under noPropertyAccessFromIndexSignature', {
		// type definitions are not generated for ecosystem CI
		skip: !!process.env.ECOSYSTEM_CI,
		timeout: 35000,
	}, async () => {
		const projectRootURL = new URL('./fixtures/astro-check-strictest-components/', import.meta.url);
		const result = await cli(
			'check',
			'--root',
			fileURLToPath(projectRootURL),
			'--tsconfig',
			fileURLToPath(new URL('./tsconfig.index-signature.json', projectRootURL)),
			'--noSync',
		).getResult();

		assert.equal(result.stdout.includes('0 errors'), true);
	});

	it('astro check explains TypeScript 7 support', async () => {
		const projectRoot = await fs.mkdtemp(join(tmpdir(), 'astro-check-ts7-'));
		const typescriptRoot = join(projectRoot, 'node_modules', 'typescript');

		try {
			await fs.mkdir(typescriptRoot, { recursive: true });
			await fs.writeFile(
				join(typescriptRoot, 'package.json'),
				JSON.stringify({
					name: 'typescript',
					version: '7.0.2',
					type: 'module',
					exports: { './package.json': './package.json' },
				}),
			);

			const result = await cli('check', '--root', projectRoot, '--noSync').getResult();

			assert.match(result.stderr, /does not currently support TypeScript 7\.0/);
		} finally {
			await fs.rm(projectRoot, { recursive: true, force: true });
		}
	});
});
