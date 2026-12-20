import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
	createBuildInternals,
	trackClientEntryCssOwners,
	trackPageData,
} from '../../../dist/core/build/internal.js';
import { pluginCSS } from '../../../dist/core/build/plugins/plugin-css.js';
import type { PageBuildData } from '../../../dist/core/build/types.js';
import { VIRTUAL_PAGE_RESOLVED_MODULE_ID } from '../../../dist/vite-plugin-pages/const.js';
import { createBasicSettings } from '../test-utils.ts';

function makePageData(component: string, moduleSpecifier: string): PageBuildData {
	return {
		key: component,
		component,
		route: { prerender: true } as any,
		moduleSpecifier,
		styles: [],
	};
}

function makeModuleGraph(
	entries: Record<
		string,
		{
			importers?: string[];
			dynamicImporters?: string[];
			importedIds?: string[];
			dynamicallyImportedIds?: string[];
		}
	>,
) {
	return {
		getModuleInfo(id: string) {
			const entry = entries[id];
			if (!entry) return null;
			return {
				id,
				importers: entry.importers ?? [],
				dynamicImporters: entry.dynamicImporters ?? [],
				importedIds: entry.importedIds ?? [],
				dynamicallyImportedIds: entry.dynamicallyImportedIds ?? [],
				meta: {},
			};
		},
	};
}

describe('pluginCSS propagated asset deduplication', () => {
	it('keeps client CSS for a client:only page when a propagated entry rendered the same CSS in SSR', async () => {
		const settings = await createBasicSettings();
		settings.config.build.inlineStylesheets = 'always';
		const internals = createBuildInternals();

		const indexPage = makePageData('src/pages/index.astro', '/src/pages/index.astro');
		trackPageData(
			internals,
			indexPage.component,
			indexPage,
			indexPage.moduleSpecifier,
			new URL(indexPage.component, settings.config.root),
		);

		const boxId = '/src/Box.svelte';
		const boxCssId = '/src/Box.svelte?svelte&type=style&lang.css';
		const postPropagatedId = '/src/post.mdx?astroPropagatedAssets';
		const cssFile = '_astro/Box.abc123.css';
		const cssSource = 'div.svelte-1{background:orange}';

		trackClientEntryCssOwners(internals, [boxId], [indexPage], []);

		const [, cssBuildPlugin, , inlineStylesheetsPlugin] = pluginCSS(
			{ settings } as any,
			internals,
		) as any[];
		inlineStylesheetsPlugin.configResolved({ build: { assetsInlineLimit: 4096 } });

		const prerenderGraph = makeModuleGraph({
			[boxCssId]: { importers: [boxId] },
			[boxId]: { importers: ['/src/post.mdx'], importedIds: [boxCssId] },
			'/src/post.mdx': { dynamicImporters: [postPropagatedId], importedIds: [boxId] },
			[postPropagatedId]: { dynamicallyImportedIds: ['/src/post.mdx'] },
		});
		const prerenderBundle: Record<string, any> = {
			'post.mjs': {
				type: 'chunk',
				fileName: 'post.mjs',
				modules: { [boxCssId]: { renderedExports: [] }, [boxId]: { renderedExports: ['default'] } },
				viteMetadata: { importedCss: new Set([cssFile]), importedAssets: new Set() },
			},
			[cssFile]: {
				type: 'asset',
				fileName: cssFile,
				name: 'Box.css',
				source: cssSource,
			},
		};
		await cssBuildPlugin.generateBundle.call(
			{ environment: { name: 'prerender' }, ...prerenderGraph },
			{},
			prerenderBundle,
		);
		await inlineStylesheetsPlugin.generateBundle.call(
			{ environment: { name: 'prerender' } },
			{},
			prerenderBundle,
		);

		const clientGraph = makeModuleGraph({
			[boxCssId]: { importers: [boxId] },
			[boxId]: { importedIds: [boxCssId] },
		});
		const clientBundle: Record<string, any> = {
			'_astro/Box.js': {
				type: 'chunk',
				fileName: '_astro/Box.js',
				modules: { [boxCssId]: { renderedExports: [] }, [boxId]: { renderedExports: ['default'] } },
				viteMetadata: { importedCss: new Set([cssFile]), importedAssets: new Set() },
			},
			[cssFile]: {
				type: 'asset',
				fileName: cssFile,
				name: 'Box.css',
				source: cssSource,
			},
		};
		await cssBuildPlugin.generateBundle.call(
			{ environment: { name: 'client' }, ...clientGraph },
			{},
			clientBundle,
		);
		await inlineStylesheetsPlugin.generateBundle.call(
			{ environment: { name: 'client' } },
			{},
			clientBundle,
		);

		assert.equal(indexPage.styles.length, 1);
		assert.deepEqual(indexPage.styles[0]?.sheet, { type: 'inline', content: cssSource });

		const postStyles = [...(internals.propagatedStylesMap.get(postPropagatedId) ?? [])];
		assert.equal(postStyles.length, 1);
		assert.deepEqual(postStyles[0], { type: 'inline', content: cssSource });
	});

	it('attributes client CSS to a propagated entry whose component was not rendered in its own SSR graph', async () => {
		const settings = await createBasicSettings();
		settings.config.build.inlineStylesheets = 'always';
		const internals = createBuildInternals();

		const boxId = '/src/Box.svelte';
		const boxCssId = '/src/Box.svelte?svelte&type=style&lang.css';
		const staticPostId = '/src/static.mdx?astroPropagatedAssets';
		const clientOnlyPostId = '/src/client-only.mdx?astroPropagatedAssets';
		const cssFile = '_astro/Box.abc123.css';
		const cssSource = 'div.svelte-1{background:orange}';

		trackClientEntryCssOwners(internals, [boxId], [], [clientOnlyPostId]);

		const [, cssBuildPlugin, , inlineStylesheetsPlugin] = pluginCSS(
			{ settings } as any,
			internals,
		) as any[];
		inlineStylesheetsPlugin.configResolved({ build: { assetsInlineLimit: 4096 } });

		const prerenderGraph = makeModuleGraph({
			[boxCssId]: { importers: [boxId] },
			[boxId]: { importers: ['/src/static.mdx'], importedIds: [boxCssId] },
			'/src/static.mdx': { dynamicImporters: [staticPostId], importedIds: [boxId] },
			[staticPostId]: { dynamicallyImportedIds: ['/src/static.mdx'] },
		});
		const prerenderBundle: Record<string, any> = {
			'static.mjs': {
				type: 'chunk',
				fileName: 'static.mjs',
				modules: { [boxCssId]: { renderedExports: [] }, [boxId]: { renderedExports: ['default'] } },
				viteMetadata: { importedCss: new Set([cssFile]), importedAssets: new Set() },
			},
			[cssFile]: {
				type: 'asset',
				fileName: cssFile,
				name: 'Box.css',
				source: cssSource,
			},
		};
		await cssBuildPlugin.generateBundle.call(
			{ environment: { name: 'prerender' }, ...prerenderGraph },
			{},
			prerenderBundle,
		);
		await inlineStylesheetsPlugin.generateBundle.call(
			{ environment: { name: 'prerender' } },
			{},
			prerenderBundle,
		);

		const clientGraph = makeModuleGraph({
			[boxCssId]: { importers: [boxId] },
			[boxId]: { importedIds: [boxCssId] },
		});
		const clientBundle: Record<string, any> = {
			'_astro/Box.js': {
				type: 'chunk',
				fileName: '_astro/Box.js',
				modules: { [boxCssId]: { renderedExports: [] }, [boxId]: { renderedExports: ['default'] } },
				viteMetadata: { importedCss: new Set([cssFile]), importedAssets: new Set() },
			},
			[cssFile]: {
				type: 'asset',
				fileName: cssFile,
				name: 'Box.css',
				source: cssSource,
			},
		};
		await cssBuildPlugin.generateBundle.call(
			{ environment: { name: 'client' }, ...clientGraph },
			{},
			clientBundle,
		);
		await inlineStylesheetsPlugin.generateBundle.call(
			{ environment: { name: 'client' } },
			{},
			clientBundle,
		);

		const staticStyles = [...(internals.propagatedStylesMap.get(staticPostId) ?? [])];
		assert.equal(staticStyles.length, 1);
		assert.deepEqual(staticStyles[0], { type: 'inline', content: cssSource });

		const clientOnlyStyles = [...(internals.propagatedStylesMap.get(clientOnlyPostId) ?? [])];
		assert.equal(clientOnlyStyles.length, 1);
		assert.deepEqual(clientOnlyStyles[0], { type: 'inline', content: cssSource });
	});

	it('skips duplicate client CSS for a propagated entry that already rendered the CSS in SSR', async () => {
		const settings = await createBasicSettings();
		settings.config.build.inlineStylesheets = 'always';
		const internals = createBuildInternals();

		const boxId = '/src/Box.svelte';
		const boxCssId = '/src/Box.svelte?svelte&type=style&lang.css';
		const hydratedPostId = '/src/hydrated.mdx?astroPropagatedAssets';
		const ssrCssFile = '_astro/hydrated.ssr.css';
		const clientCssFile = '_astro/Box.client.css';
		const cssSource = 'div.svelte-1{background:orange}';

		trackClientEntryCssOwners(internals, [boxId], [], [hydratedPostId]);

		const [, cssBuildPlugin, , inlineStylesheetsPlugin] = pluginCSS(
			{ settings } as any,
			internals,
		) as any[];
		inlineStylesheetsPlugin.configResolved({ build: { assetsInlineLimit: 4096 } });

		const prerenderGraph = makeModuleGraph({
			[boxCssId]: { importers: [boxId] },
			[boxId]: { importers: ['/src/hydrated.mdx'], importedIds: [boxCssId] },
			'/src/hydrated.mdx': { dynamicImporters: [hydratedPostId], importedIds: [boxId] },
			[hydratedPostId]: { dynamicallyImportedIds: ['/src/hydrated.mdx'] },
		});
		const prerenderBundle: Record<string, any> = {
			'hydrated.mjs': {
				type: 'chunk',
				fileName: 'hydrated.mjs',
				modules: { [boxCssId]: { renderedExports: [] }, [boxId]: { renderedExports: ['default'] } },
				viteMetadata: { importedCss: new Set([ssrCssFile]), importedAssets: new Set() },
			},
			[ssrCssFile]: {
				type: 'asset',
				fileName: ssrCssFile,
				name: 'hydrated.css',
				source: cssSource,
			},
		};
		await cssBuildPlugin.generateBundle.call(
			{ environment: { name: 'prerender' }, ...prerenderGraph },
			{},
			prerenderBundle,
		);
		await inlineStylesheetsPlugin.generateBundle.call(
			{ environment: { name: 'prerender' } },
			{},
			prerenderBundle,
		);

		const clientGraph = makeModuleGraph({
			[boxCssId]: { importers: [boxId] },
			[boxId]: { importedIds: [boxCssId] },
		});
		const clientChunk = {
			type: 'chunk',
			fileName: '_astro/Box.js',
			modules: { [boxCssId]: { renderedExports: [] }, [boxId]: { renderedExports: ['default'] } },
			viteMetadata: { importedCss: new Set([clientCssFile]), importedAssets: new Set() },
		};
		const clientBundle: Record<string, any> = {
			'_astro/Box.js': clientChunk,
			[clientCssFile]: {
				type: 'asset',
				fileName: clientCssFile,
				name: 'Box.css',
				source: cssSource,
			},
		};
		await cssBuildPlugin.generateBundle.call(
			{ environment: { name: 'client' }, ...clientGraph },
			{},
			clientBundle,
		);
		await inlineStylesheetsPlugin.generateBundle.call(
			{ environment: { name: 'client' } },
			{},
			clientBundle,
		);

		assert.equal(clientBundle[clientCssFile], undefined);
		assert.equal(clientChunk.viteMetadata.importedCss.size, 0);
		const hydratedStyles = [...(internals.propagatedStylesMap.get(hydratedPostId) ?? [])];
		assert.equal(hydratedStyles.length, 1);
	});
});

describe('pluginCSS inline stylesheets', () => {
	it('does not inline the SSR copy of a stylesheet into a page the prerender build already rendered', async () => {
		const settings = await createBasicSettings();
		settings.config.build.inlineStylesheets = 'always';
		const internals = createBuildInternals();

		const indexPage = makePageData('src/pages/index.astro', '/src/pages/index.astro');
		trackPageData(
			internals,
			indexPage.component,
			indexPage,
			indexPage.moduleSpecifier,
			new URL(indexPage.component, settings.config.root),
		);

		const serverPage = makePageData('src/pages/server.astro', '/src/pages/server.astro');
		serverPage.route = { prerender: false } as any;
		trackPageData(
			internals,
			serverPage.component,
			serverPage,
			serverPage.moduleSpecifier,
			new URL(serverPage.component, settings.config.root),
		);

		const cssId = '/src/styles/global.css';
		// The SSR build renames its asset to the prerender build's file name, and the two builds
		// can emit different CSS text (different `build.cssTarget` per environment).
		const cssFile = '_astro/index.abc123.css';
		const prerenderCss = ':root{color-scheme:light}body{margin:0}';
		const ssrCss =
			':root{--lightningcss-light:initial;--lightningcss-dark: ;color-scheme:light}body{margin:0}';

		const [, cssBuildPlugin, , inlineStylesheetsPlugin] = pluginCSS(
			{ settings } as any,
			internals,
		) as any[];
		inlineStylesheetsPlugin.configResolved({ build: { assetsInlineLimit: 4096 } });

		// `pagesByViteID` is keyed by the absolute module id of the page.
		const indexModuleId = fileURLToPath(new URL(indexPage.component, settings.config.root));
		const serverModuleId = fileURLToPath(new URL(serverPage.component, settings.config.root));

		const makeGraph = (pageId: string) =>
			makeModuleGraph({
				[cssId]: { importers: [pageId] },
				[pageId]: {
					importers: [`${VIRTUAL_PAGE_RESOLVED_MODULE_ID}?astro&type=page`],
					importedIds: [cssId],
				},
			});
		const makeBundle = (pageId: string, source: string) => ({
			[`${pageId}.mjs`]: {
				type: 'chunk',
				fileName: `${pageId}.mjs`,
				modules: { [cssId]: { renderedExports: [] }, [pageId]: { renderedExports: [] } },
				viteMetadata: { importedCss: new Set([cssFile]), importedAssets: new Set() },
			},
			[cssFile]: { type: 'asset', fileName: cssFile, name: 'index.css', source },
		});

		const prerenderBundle: Record<string, any> = makeBundle(indexModuleId, prerenderCss);
		await cssBuildPlugin.generateBundle.call(
			{ environment: { name: 'prerender' }, ...makeGraph(indexModuleId) },
			{},
			prerenderBundle,
		);
		await inlineStylesheetsPlugin.generateBundle.call(
			{ environment: { name: 'prerender' } },
			{},
			prerenderBundle,
		);

		const ssrBundle: Record<string, any> = makeBundle(serverModuleId, ssrCss);
		await cssBuildPlugin.generateBundle.call(
			{ environment: { name: 'ssr' }, ...makeGraph(serverModuleId) },
			{},
			ssrBundle,
		);
		await inlineStylesheetsPlugin.generateBundle.call(
			{ environment: { name: 'ssr' } },
			{},
			ssrBundle,
		);

		assert.deepEqual(
			indexPage.styles.map((s) => s.sheet),
			[{ type: 'inline', content: prerenderCss }],
		);
		assert.deepEqual(
			serverPage.styles.map((s) => s.sheet),
			[{ type: 'inline', content: ssrCss }],
		);
	});
});
