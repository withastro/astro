import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { afterEach, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { addToGitignore, getDiffContent } from '../../../dist/cli/add/index.js';
import { CommandExecutionError } from '../../../dist/cli/errors.js';
import { TinyexecCommandExecutor } from '../../../dist/cli/infra/tinyexec-command-executor.js';
import { SpyLogger, createFixture } from '../test-utils.ts';

describe('CLI add', () => {
	describe('getDiffContent()', () => {
		const mark = (text: string) => `[${text}]`;

		it('highlights only the added lines', () => {
			const input = `// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  integrations: [react()]
});
`;
			const output = `// @ts-check
import { defineConfig } from 'astro/config';

import mdx from '@astrojs/mdx';

// https://astro.build/config
export default defineConfig({
  integrations: [react(), mdx()]
});
`;
			assert.equal(
				getDiffContent(input, output, mark),
				`// @ts-check
import { defineConfig } from 'astro/config';

[import mdx from '@astrojs/mdx';]

// https://astro.build/config
export default defineConfig({
  integrations: [react()[, mdx()]]
});
`,
			);
		});

		it('highlights an addition in place when the same text appears earlier', () => {
			assert.equal(getDiffContent('a\nb\n', 'a\nb\na\n', mark), 'a\nb\n[a]\n');
		});

		it('returns null when nothing but whitespace was added', () => {
			assert.equal(getDiffContent('a  b\n', 'a b\n', mark), null);
			assert.equal(getDiffContent('a\n', 'a\n\n', mark), null);
			assert.equal(getDiffContent('a\n', 'a\n', mark), null);
		});

		it('returns null when text was only removed', () => {
			assert.equal(getDiffContent('a\nb\n', 'a\n', mark), null);
		});
	});

	describe('addToGitignore()', () => {
		const logger = new SpyLogger();
		const commandExecutor = new TinyexecCommandExecutor();
		let fixture: Awaited<ReturnType<typeof createFixture>>;
		let root: URL;
		let options: Parameters<typeof addToGitignore>[1];

		async function setFixture(tree: Parameters<typeof createFixture>[0]) {
			fixture = await createFixture(tree);
			root = pathToFileURL(fixture.path + '/');
			options = { root, flags: { _: [], yes: true }, logger, commandExecutor };
			await commandExecutor.execute('git', ['init'], { cwd: fixture.path, stdio: 'ignore' });
		}

		async function readGitignore() {
			return fs.readFile(new URL('.gitignore', root), 'utf-8');
		}

		afterEach(async () => {
			await fixture.rm();
		});

		for (const [packageName, expected] of [
			['@astrojs/cloudflare', '.wrangler/\nworker-configuration.d.ts\n'],
			['@astrojs/netlify', '.netlify/\n'],
			['@astrojs/vercel', '.vercel\n'],
		]) {
			it(`creates .gitignore for ${packageName}`, async () => {
				await setFixture({});
				await addToGitignore([packageName], options);
				assert.equal(await readGitignore(), expected);
			});
		}

		it('leaves .gitignore absent for integrations without adapter rules', async () => {
			await setFixture({});
			await addToGitignore(['@astrojs/react', '@astrojs/node'], options);
			await assert.rejects(readGitignore(), { code: 'ENOENT' });
		});

		it('does not create .gitignore when all entries are already present', async () => {
			await setFixture({ '.gitignore': '.vercel\n' });

			await addToGitignore(['@astrojs/vercel'], options);

			const content = await readGitignore();
			assert.equal(content, '.vercel\n');
		});

		it('still creates entries when similar entries exist', async () => {
			const original = '.wrangler/\nworker-configuration.d.ts.bak\n';
			await setFixture({ '.gitignore': original });

			await addToGitignore(['@astrojs/cloudflare'], options);

			const content = await readGitignore();
			assert.equal(content, `${original}\nworker-configuration.d.ts\n`);
		});

		it('appends missing entries to an existing .gitignore', async () => {
			await setFixture({ '.gitignore': 'node_modules\n' });

			await addToGitignore(['@astrojs/vercel'], options);

			const content = await readGitignore();
			assert.equal(content, 'node_modules\n\n.vercel\n');
		});

		it('only appends entries not already in .gitignore', async () => {
			await setFixture({ '.gitignore': '.wrangler\n' });

			await addToGitignore(['@astrojs/cloudflare'], options);

			const content = await readGitignore();
			assert.equal(content, '.wrangler\n\nworker-configuration.d.ts\n');
		});

		it('does not modify .gitignore when all entries are already present', async () => {
			const original = '.wrangler\nworker-configuration.d.ts\n';
			await setFixture({ '.gitignore': original });

			await addToGitignore(['@astrojs/cloudflare'], options);

			const content = await readGitignore();
			assert.equal(content, original);
		});

		it('preserves a negated file under an ignored adapter directory', async () => {
			const original = '.vercel/*\n!.vercel/project.json\n';
			await setFixture({ '.gitignore': original });

			await addToGitignore(['@astrojs/vercel'], options);

			const content = await readGitignore();
			assert.equal(content, original);
		});

		for (const rule of ['.vercel/output/', '\\.vercel/output/', '.ver\\cel/output/']) {
			it(`preserves the Vercel output rule ${rule}`, async () => {
				const original = `${rule}\n`;
				await setFixture({ '.gitignore': original });

				await addToGitignore(['@astrojs/vercel'], options);

				assert.equal(await readGitignore(), original);
			});
		}

		it('preserves exceptions in the adapter directory’s own .gitignore', async () => {
			await setFixture({
				'.netlify/.gitignore': '*\n!state.json\n',
				'.netlify/state.json': '{}',
			});

			await addToGitignore(['@astrojs/netlify'], options);

			await assert.rejects(fs.stat(new URL('.gitignore', root)), { code: 'ENOENT' });
			const { stdout } = await commandExecutor.execute(
				'git',
				['ls-files', '--others', '--exclude-standard', '--', '.netlify/state.json'],
				{ cwd: fixture.path },
			);
			assert.equal(stdout.trimEnd(), '.netlify/state.json');
		});

		it('recognizes a shared wildcard rule for the Cloudflare declaration file', async () => {
			const original = '.wrangler/\n*.d.ts\n';
			await setFixture({ '.gitignore': original });

			await addToGitignore(['@astrojs/cloudflare'], options);

			assert.equal(await readGitignore(), original);
		});

		it('preserves an inherited Netlify rule without creating a package .gitignore', async () => {
			const original = 'apps/site/.netlify/*\n!apps/site/.netlify/state.json\n';
			await setFixture({ '.gitignore': original, 'apps/site/package.json': '{}' });
			const site = new URL('apps/site/', root);

			await addToGitignore(['@astrojs/netlify'], { ...options, root: site });

			await assert.rejects(fs.stat(new URL('.gitignore', site)), { code: 'ENOENT' });
			assert.equal(await readGitignore(), original);
		});

		it('creates a package .gitignore with only entries missing from its ancestor rules', async () => {
			await setFixture({
				'apps/.gitignore': '*/.wrangler/state/\nother/worker-configuration.d.ts\n',
				'apps/site/package.json': '{}',
			});
			const site = new URL('apps/site/', root);

			await addToGitignore(['@astrojs/cloudflare'], { ...options, root: site });

			assert.equal(
				await fs.readFile(new URL('.gitignore', site), 'utf8'),
				'worker-configuration.d.ts\n',
			);
		});

		it('adds an adapter directory when unrelated wildcard rules exist', async () => {
			const original = '[abc]\n*test*\n*probe*\n';
			await setFixture({
				'.gitignore': original,
				'fixtures/.netlify': '',
				'.netlify/state.json': '{}',
			});

			await addToGitignore(['@astrojs/netlify'], options);

			const content = await readGitignore();
			assert.equal(content, `${original}\n.netlify/\n`);
			const { stdout } = await commandExecutor.execute(
				'git',
				[
					'ls-files',
					'--others',
					'--exclude-standard',
					'--',
					'fixtures/.netlify',
					'.netlify/state.json',
				],
				{ cwd: fixture.path },
			);
			assert.equal(stdout.trimEnd(), 'fixtures/.netlify');
		});

		it('adds an entry ignored only by .git/info/exclude', async () => {
			await setFixture({ '.gitignore': 'node_modules\n', '.git/info/exclude': '.netlify\n' });

			await addToGitignore(['@astrojs/netlify'], options);

			const content = await readGitignore();
			assert.equal(content, 'node_modules\n\n.netlify/\n');
		});

		it('adds an entry even if ignored by core.excludesFile', async () => {
			await setFixture({ '.gitignore': 'node_modules\n', 'global-excludes': '.netlify\n' });
			await commandExecutor.execute(
				'git',
				['config', 'core.excludesFile', `${fixture.path}/global-excludes`],
				{ cwd: fixture.path, stdio: 'ignore' },
			);

			await addToGitignore(['@astrojs/netlify'], options);

			const content = await readGitignore();
			assert.equal(content, 'node_modules\n\n.netlify/\n');
		});

		it('uses .gitignore content when git checks are unavailable', async () => {
			const original = '# regenerate worker-configuration.d.ts\n.vercel\n.netlify-backup\n';
			await setFixture({ '.gitignore': original });

			await addToGitignore(['@astrojs/netlify', '@astrojs/cloudflare', '@astrojs/vercel'], {
				...options,
				commandExecutor: {
					async execute() {
						throw new CommandExecutionError('Not a git repository', { exitCode: 128 });
					},
				},
			});

			const content = await readGitignore();
			assert.equal(content, `${original}\n.netlify/\n.wrangler/\nworker-configuration.d.ts\n`);
		});

		it('does not duplicate an ignore rule for a tracked file', async () => {
			const original = '.wrangler/\nworker-configuration.d.ts\n';
			await setFixture({ '.gitignore': original, 'worker-configuration.d.ts': '' });
			await commandExecutor.execute('git', ['add', '-f', 'worker-configuration.d.ts'], {
				cwd: fixture.path,
				stdio: 'ignore',
			});

			await addToGitignore(['@astrojs/cloudflare'], options);

			const content = await readGitignore();
			assert.equal(content, original);
		});

		it('does not treat a leading space as an existing ignore rule', async () => {
			await setFixture({ '.gitignore': ' .netlify\n' });

			await addToGitignore(['@astrojs/netlify'], options);

			const content = await readGitignore();
			assert.equal(content, ' .netlify\n\n.netlify/\n');
		});
	});
});
