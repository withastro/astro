import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizePath, resolveConfig } from 'vite';
import astro from '../dist/index.js';
import { hostAstroUsesRootRelativeIds } from '../dist/internal/core/host-astro.js';

const tempDirs: string[] = [];

function createProject(astroVersion?: string): URL {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-astro-'));
	tempDirs.push(dir);
	fs.writeFileSync(path.join(dir, 'package.json'), '{}');
	if (astroVersion) {
		const astroDir = path.join(dir, 'node_modules', 'astro');
		fs.mkdirSync(astroDir, { recursive: true });
		fs.writeFileSync(
			path.join(astroDir, 'package.json'),
			JSON.stringify({ name: 'astro', version: astroVersion }),
		);
	}
	return pathToFileURL(`${dir}/`);
}

after(() => {
	for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

describe('hostAstroUsesRootRelativeIds', () => {
	it('returns false for Astro 7.4.x, whose manifest keys are absolute', () => {
		assert.equal(hostAstroUsesRootRelativeIds(createProject('7.4.13')), false);
	});

	it('returns true for Astro 7.5 and later', () => {
		assert.equal(hostAstroUsesRootRelativeIds(createProject('7.5.0')), true);
		assert.equal(hostAstroUsesRootRelativeIds(createProject('7.12.1')), true);
		assert.equal(hostAstroUsesRootRelativeIds(createProject('8.0.0-beta.1')), true);
	});

	it('returns true when astro cannot be resolved from the root', () => {
		assert.equal(hostAstroUsesRootRelativeIds(createProject()), true);
	});
});

describe('component ids in builds driven by the astro CLI', () => {
	async function compileIsland(astroVersion: string) {
		const root = createProject(astroVersion);
		const rootPath = normalizePath(fileURLToPath(root));
		const plugins = astro(
			{},
			{
				compileConfig: {
					root,
					publicDir: new URL('./public/', root),
					base: '/',
					compressHTML: false,
					scopedStyleStrategy: 'attribute',
					devToolbar: { enabled: false },
				} as any,
				logger: { debug() {} },
				toolbarEnabled: () => false,
			},
		);
		const plugin = plugins.find((p) => p.name === 'astro:build') as any;
		const viteConfig = await resolveConfig(
			{ configFile: false, logLevel: 'silent', root: rootPath },
			'build',
		);
		await plugin.configResolved(viteConfig);
		const result = await plugin.transform.handler.call(
			{ environment: { config: { command: 'build', consumer: 'server' } }, addWatchFile() {} },
			`---\nimport Counter from './Counter.jsx';\n---\n<Counter client:load />`,
			`${rootPath}src/pages/index.astro`,
		);
		return { code: result.code as string, rootPath };
	}

	it('emits absolute ids for Astro 7.4.x', async () => {
		const { code, rootPath } = await compileIsland('7.4.13');
		assert.ok(code.includes(`"client:component-path": "${rootPath}src/pages/Counter.jsx"`), code);
		assert.ok(code.includes(`}, "${rootPath}src/pages/index.astro"`), code);
	});

	it('emits root-relative ids for Astro 7.5 and later', async () => {
		const { code } = await compileIsland('7.5.0');
		assert.match(code, /"client:component-path": "\/src\/pages\/Counter.jsx"/);
		assert.match(code, /\}, "\/src\/pages\/index.astro"/);
	});
});
