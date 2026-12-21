import assert from 'node:assert';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import path from 'node:path';

describe('astro-check - binary', async () => {
	it('checks again when a watched file changes', { timeout: 30_000 }, async (t) => {
		const root = await mkdtemp(path.join(import.meta.dirname, 'watch-project-'));
		let closed: Promise<void> | undefined;
		let childError: Error | undefined;
		t.after(async () => {
			await closed;
			await rm(root, { recursive: true, force: true });
			assert.ifError(childError);
		});
		await writeFile(path.join(root, 'tsconfig.json'), '{"include":["*.ts"]}');
		const file = path.join(root, 'index.ts');
		await writeFile(file, 'export const value: number = "wrong";');
		const child = spawn(
			process.execPath,
			[fileURLToPath(new URL('../bin/astro-check.js', import.meta.url)), '--watch'],
			{
				cwd: root,
				stdio: ['ignore', 'pipe', 'inherit'],
				signal: t.signal,
			},
		);
		child.on('error', (error) => {
			if (!t.signal.aborted || error.name !== 'AbortError') childError = error;
		});
		closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
		try {
			const lines = createInterface({ input: child.stdout });
			const results: string[] = [];
			let output = '';
			for await (const line of lines) {
				output += stripVTControlCharacters(line) + '\n';
				if (!line.includes('Watching for changes')) continue;
				results.push(output);
				if (results.length === 2) break;
				await writeFile(file, 'export const value: number = 1;');
				output = '';
			}
			assert.match(results[0], /\b1 error\b/);
			assert.match(results[1], /\b0 errors\b/);
		} finally {
			child.kill();
		}
	});

	it('Can run the binary', async () => {
		const pkgPath = fileURLToPath(new URL('..', import.meta.url));
		const binPath = path.join(pkgPath, 'bin', 'astro-check.js');
		const fixturePath = path.join(pkgPath, 'test', 'fixture');
		const childProcess = spawnSync('node', [binPath], {
			// Set the working directory to the fixture directory so that `astro check` can use the tsconfig in the fixture directory.
			cwd: fixturePath,
		});

		assert.strictEqual(childProcess.status, 1);
		assert.ok(childProcess.stdout.toString().includes('Getting diagnostics for Astro files in'));
		assert.ok(childProcess.stdout.toString().includes('1 error'));
		assert.ok(childProcess.stdout.toString().includes('1 warning'));
		assert.ok(childProcess.stdout.toString().includes('1 hint'));
	});

	it('Parses the first command-line argument', async () => {
		const pkgPath = fileURLToPath(new URL('..', import.meta.url));
		const binPath = path.join(pkgPath, 'bin', 'astro-check.js');
		const fixturePath = path.join(pkgPath, 'test', 'fixture');
		const childProcess = spawnSync('node', [binPath, '--help'], {
			cwd: fixturePath,
		});

		assert.strictEqual(childProcess.status, 0);
		assert.ok(childProcess.stdout.toString().includes('--tsconfig'));
		assert.ok(!childProcess.stdout.toString().includes('Getting diagnostics for Astro files in'));
	});
});
