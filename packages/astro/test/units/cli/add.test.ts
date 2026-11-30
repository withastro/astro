import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { addToGitignore } from '../../../dist/cli/add/index.js';
import { TinyexecCommandExecutor } from '../../../dist/cli/infra/tinyexec-command-executor.js';
import { SpyLogger, createFixture } from '../test-utils.ts';
import type { Flags } from '../../../dist/cli/flags.d.ts';

describe('CLI add', () => {
	describe('addToGitignore()', () => {
		// Bypass the interactive prompt in all tests
		const YES_FLAGS = { yes: true } as Partial<Flags> as Flags;

		const logger = new SpyLogger();
		const commandExecutor = new TinyexecCommandExecutor();
		let fixture: Awaited<ReturnType<typeof createFixture>>;
		let root: URL;
		let commonArgs: Omit<Parameters<typeof addToGitignore>[0], 'entries'>;

		async function setFixture(tree: Parameters<typeof createFixture>[0], initializeGit = true) {
			if (fixture) await fixture.rm();
			fixture = await createFixture(tree);
			root = pathToFileURL(fixture.path + '/');
			commonArgs = { root, flags: YES_FLAGS, logger, commandExecutor };
			if (initializeGit) {
				await commandExecutor.execute('git', ['init'], { cwd: fixture.path, stdio: 'ignore' });
			}
		}

		async function readGitignore() {
			return fs.readFile(new URL('.gitignore', root), 'utf-8');
		}

		beforeEach(async () => {
			await setFixture({});
		});

		afterEach(async () => {
			await fixture.rm();
		});

		it('creates .gitignore with entries when it does not exist', async () => {
			await addToGitignore({ ...commonArgs, entries: [{ type: 'folder', path: '.vercel' }] });

			const content = await readGitignore();
			assert.equal(content, '.vercel\n');
		});

		it('creates .gitignore with multiple entries when it does not exist', async () => {
			await addToGitignore({
				...commonArgs,
				entries: [
					{ type: 'folder', path: '.wrangler' },
					{ type: 'file', path: 'worker-configuration.d.ts' },
				],
			});

			const content = await readGitignore();
			assert.ok(content.includes('.wrangler'));
			assert.ok(content.includes('worker-configuration.d.ts'));
		});

		it('does not create .gitignore when all entries are already present', async () => {
			await setFixture({ '.gitignore': '.vercel\n' });

			await addToGitignore({ ...commonArgs, entries: [{ type: 'folder', path: '.vercel' }] });

			const content = await readGitignore();
			assert.equal(content, '.vercel\n');
		});

		it('still creates entries when similar entries exist', async () => {
			await setFixture({ '.gitignore': '.worker-configuration.d.ts.bak\n' });

			await addToGitignore({
				...commonArgs,
				entries: [{ type: 'file', path: '.worker-configuration.d.ts' }],
			});

			const content = await readGitignore();
			assert.equal(content, '.worker-configuration.d.ts.bak\n\n.worker-configuration.d.ts\n');
		});

		it('appends missing entries to an existing .gitignore', async () => {
			await setFixture({ '.gitignore': 'node_modules\n' });

			await addToGitignore({ ...commonArgs, entries: [{ type: 'folder', path: '.vercel' }] });

			const content = await readGitignore();
			assert.ok(content.includes('node_modules'));
			assert.ok(content.includes('.vercel'));
		});

		it('only appends entries not already in .gitignore', async () => {
			await setFixture({ '.gitignore': '.wrangler\n' });

			await addToGitignore({
				...commonArgs,
				entries: [
					{ type: 'folder', path: '.wrangler' },
					{ type: 'file', path: 'worker-configuration.d.ts' },
				],
			});

			const content = await readGitignore();
			// .wrangler is not duplicated
			assert.equal(content.indexOf('.wrangler'), content.lastIndexOf('.wrangler'));
			assert.ok(content.includes('worker-configuration.d.ts'));
		});

		it('does not modify .gitignore when all entries are already present', async () => {
			const original = '.wrangler\nworker-configuration.d.ts\n';
			await setFixture({ '.gitignore': original });

			await addToGitignore({
				...commonArgs,
				entries: [
					{ type: 'folder', path: '.wrangler' },
					{ type: 'file', path: 'worker-configuration.d.ts' },
				],
			});

			const content = await readGitignore();
			assert.equal(content, original);
		});

		it('preserves a negated file under an ignored adapter directory', async () => {
			const original = '.vercel/*\n!.vercel/project.json\n';
			await setFixture({ '.gitignore': original });

			await addToGitignore({ ...commonArgs, entries: [{ type: 'folder', path: '.vercel' }] });

			const content = await readGitignore();
			assert.equal(content, original);
		});

		it('adds an adapter directory when broad rules exist that might matche probe names', async () => {
			const original = '*test*\n*probe*\n';
			await setFixture({ '.gitignore': original });

			await addToGitignore({ ...commonArgs, entries: [{ type: 'folder', path: '.netlify' }] });

			const content = await readGitignore();
			assert.equal(content, `${original}\n.netlify\n`);
		});

		it('adds an entry ignored only by .git/info/exclude', async () => {
			await setFixture({ '.gitignore': 'node_modules\n', '.git/info/exclude': '.netlify\n' });

			await addToGitignore({ ...commonArgs, entries: [{ type: 'folder', path: '.netlify' }] });

			const content = await readGitignore();
			assert.equal(content, 'node_modules\n\n.netlify\n');
		});

		it('adds an entry even if ignored by core.excludesFile', async () => {
			await setFixture({ '.gitignore': 'node_modules\n', 'global-excludes': '.netlify\n' });
			await commandExecutor.execute(
				'git',
				['config', 'core.excludesFile', `${fixture.path}/global-excludes`],
				{ cwd: fixture.path, stdio: 'ignore' },
			);

			await addToGitignore({ ...commonArgs, entries: [{ type: 'folder', path: '.netlify' }] });

			const content = await readGitignore();
			assert.equal(content, 'node_modules\n\n.netlify\n');
		});

		it('uses .gitignore content when git checks are unavailable', async () => {
			await setFixture({ '.gitignore': '.vercel\n' }, false);

			await addToGitignore({ ...commonArgs, entries: [{ type: 'folder', path: '.vercel' }] });

			const content = await readGitignore();
			assert.equal(content, '.vercel\n');
		});

		it('does not duplicate an ignore rule for a tracked file', async () => {
			const original = 'worker-configuration.d.ts\n';
			await setFixture({ '.gitignore': original, 'worker-configuration.d.ts': '' });
			await commandExecutor.execute('git', ['add', '-f', 'worker-configuration.d.ts'], {
				cwd: fixture.path,
				stdio: 'ignore',
			});

			await addToGitignore({
				...commonArgs,
				entries: [{ type: 'file', path: 'worker-configuration.d.ts' }],
			});

			const content = await readGitignore();
			assert.equal(content, original);
		});

		it('does not treat a leading space as an existing ignore rule', async () => {
			await setFixture({ '.gitignore': ' .netlify\n' });

			await addToGitignore({ ...commonArgs, entries: [{ type: 'folder', path: '.netlify' }] });

			const content = await readGitignore();
			assert.equal(content, ' .netlify\n\n.netlify\n');
		});
	});
});
