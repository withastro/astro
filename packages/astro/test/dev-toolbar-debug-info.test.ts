import assert from 'node:assert/strict';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isRunnableDevEnvironment } from 'vite';
import { loadFixture } from './test-utils.ts';
import { createFixture } from './units/test-utils.ts';

for (const enabled of [false, true]) {
	it(`collects debug info on demand with devToolbar.enabled=${enabled}`, async (t) => {
		let collections = 0;
		const project = await createFixture({
			'node_modules/astro': ({ symlink }) =>
				symlink(fileURLToPath(new URL('../', import.meta.url))),
			'.astro/settings.json': JSON.stringify({ devToolbar: { enabled: true } }),
			'src/pages/index.astro': '<p>Home</p>',
			'src/pages/page.astro': '<p>Second page</p>',
		});
		t.after(() => project.rm());
		const fixture = await loadFixture({
			root: project.path,
			devToolbar: { enabled },
			vite: {
				plugins: [
					{
						name: 'count-debug-info-collections',
						enforce: 'pre',
						async configureServer(server) {
							const module = fileURLToPath(
								new URL('../dist/cli/info/infra/dev-debug-info-provider.js', import.meta.url),
							);
							for (const environment of [server.environments.ssr, server.environments.prerender]) {
								if (!isRunnableDevEnvironment(environment)) continue;
								const { DevDebugInfoProvider } =
									await environment.runner.import<
										typeof import('../dist/cli/info/infra/dev-debug-info-provider.js')
									>(module);
								t.mock.method(DevDebugInfoProvider.prototype, 'get', async () => {
									collections++;
									return [['Astro', 'toolbar-test']];
								});
							}
						},
					},
				],
			},
		});
		const server = await fixture.startDevServer();
		try {
			assert.equal(collections, 0);

			const pages = await Promise.all(
				['/', '/page'].map(async (url) => {
					const response = await fixture.fetch(url);
					assert.equal(response.status, 200);
					return response.text();
				}),
			);
			for (const html of pages) assert.equal(html.includes('toolbar-test'), enabled);
			assert.equal(collections, enabled ? 1 : 0);
		} finally {
			await server.stop();
		}
	});
}
