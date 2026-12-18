import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { after, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { parseAst } from 'vite';
import { PROPAGATED_ASSET_FLAG } from '../../../dist/content/consts.js';
import { pluginIncremental } from '../../../dist/core/build/plugins/plugin-incremental.js';
import { VIRTUAL_PAGE_RESOLVED_MODULE_ID } from '@astrojs/vite-plugin-router/_internal/vite-plugin-pages/const.js';

const ROOT = new URL('file:///project/');
const PAGE_ID = '/project/src/pages/[slug].astro';
const COMPONENT = 'src/pages/[slug].astro';
const RED = '/project/src/assets/red.png';
const BLUE = '/project/src/assets/blue.png';
const VIDEO = '/project/src/assets/clip.mp4';

const HANDLE_ONE = 'VRAku6fjghkApIISiBWPzg';
const HANDLE_TWO = 'WPGYjwIlzWVNM1bYhOc83w';

function moduleInfo(
	id: string,
	{
		code = '',
		importedIds = [] as string[],
		dynamicallyImportedIds = [] as string[],
		importers = [] as string[],
		meta = {} as Record<string, unknown>,
	} = {},
) {
	return {
		id,
		code,
		importedIds,
		importers,
		dynamicallyImportedIds,
		dynamicImporters: [] as string[],
		meta,
	};
}

function imageCode(handle: string) {
	return `export default {"src":"__ASTRO_ASSET_IMAGE__${handle}__","width":1,"height":1}`;
}

function assetCode(handle: string) {
	return `export default "__VITE_ASSET__${handle}__"`;
}

function rolldownAssetCode(handle: string) {
	return `export default import.meta.ROLLDOWN_FILE_URL_${handle}`;
}

function pluginContext(
	codeByModule: Record<string, string>,
	fileNames: Record<string, string>,
	importedIds: string[],
) {
	const modules = new Map([
		[
			PAGE_ID,
			moduleInfo(PAGE_ID, {
				code: 'export default page',
				importedIds,
				importers: [VIRTUAL_PAGE_RESOLVED_MODULE_ID],
			}),
		],
		...importedIds.map((id) => [id, moduleInfo(id, { code: codeByModule[id] })] as const),
	]);

	return {
		environment: { name: 'prerender' },
		getModuleIds: () => modules.keys(),
		getModuleInfo: (id: string) => modules.get(id) ?? null,
		getFileName: (handle: string) => {
			const fileName = fileNames[handle];
			if (!fileName) throw new Error(`Unknown reference id ${handle}`);
			return fileName;
		},
	};
}

function dependencyHash(
	codeByModule: Record<string, string>,
	fileNames: Record<string, string>,
	importedIds = Object.keys(codeByModule),
	{
		transforms = {} as Record<string, string>,
		metaByModule = {} as Record<string, Record<string, unknown>>,
	} = {},
) {
	const internals = { pagesByViteID: new Map([[PAGE_ID, { component: COMPONENT }]]) } as any;
	const plugin = pluginIncremental(internals, ROOT) as any;
	const ctx = pluginContext(codeByModule, fileNames, importedIds);
	for (const [id, meta] of Object.entries(metaByModule)) {
		const info = ctx.getModuleInfo(id);
		if (info) {
			Object.assign(info.meta, meta);
		}
	}
	const transformHandler =
		typeof plugin.transform === 'function' ? plugin.transform : plugin.transform.handler;
	for (const [id, code] of Object.entries(transforms)) {
		const result = transformHandler.call(ctx, code, id);
		if (result?.meta) {
			const info = ctx.getModuleInfo(id);
			if (info) {
				Object.assign(info.meta, result.meta);
			}
		}
	}
	plugin.generateBundle.call(ctx);
	return internals.pageDependencyHashes.get(COMPONENT);
}

describe('pluginIncremental', () => {
	describe('dependency hash', () => {
		it('is stable when the same images are emitted with different handles', () => {
			const first = dependencyHash(
				{ [RED]: imageCode(HANDLE_ONE), [BLUE]: imageCode(HANDLE_TWO) },
				{ [HANDLE_ONE]: '_astro/red.aaaa.png', [HANDLE_TWO]: '_astro/blue.bbbb.png' },
			);
			const second = dependencyHash(
				{ [RED]: imageCode(HANDLE_TWO), [BLUE]: imageCode(HANDLE_ONE) },
				{ [HANDLE_TWO]: '_astro/red.aaaa.png', [HANDLE_ONE]: '_astro/blue.bbbb.png' },
			);
			assert.equal(first, second);
		});

		it('is stable when the same non-image assets are emitted with different handles', () => {
			const first = dependencyHash(
				{ [RED]: imageCode(HANDLE_ONE), [VIDEO]: assetCode(HANDLE_TWO) },
				{ [HANDLE_ONE]: '_astro/red.aaaa.png', [HANDLE_TWO]: '_astro/clip.cccc.mp4' },
			);
			const second = dependencyHash(
				{ [RED]: imageCode(HANDLE_TWO), [VIDEO]: assetCode(HANDLE_ONE) },
				{ [HANDLE_TWO]: '_astro/red.aaaa.png', [HANDLE_ONE]: '_astro/clip.cccc.mp4' },
			);
			assert.equal(first, second);
		});

		it('is stable when Rolldown emits the same assets with different handles', () => {
			const first = dependencyHash(
				{ [RED]: rolldownAssetCode(HANDLE_ONE), [VIDEO]: rolldownAssetCode(HANDLE_TWO) },
				{ [HANDLE_ONE]: '_astro/red.aaaa.png', [HANDLE_TWO]: '_astro/clip.cccc.mp4' },
			);
			const second = dependencyHash(
				{ [RED]: rolldownAssetCode(HANDLE_TWO), [VIDEO]: rolldownAssetCode(HANDLE_ONE) },
				{ [HANDLE_TWO]: '_astro/red.aaaa.png', [HANDLE_ONE]: '_astro/clip.cccc.mp4' },
			);
			assert.equal(first, second);
		});

		it('changes when an imported image resolves to a different file name', () => {
			const code = { [RED]: imageCode(HANDLE_ONE), [BLUE]: imageCode(HANDLE_TWO) };
			const first = dependencyHash(code, {
				[HANDLE_ONE]: '_astro/red.aaaa.png',
				[HANDLE_TWO]: '_astro/blue.bbbb.png',
			});
			const second = dependencyHash(code, {
				[HANDLE_ONE]: '_astro/red.dddd.png',
				[HANDLE_TWO]: '_astro/blue.bbbb.png',
			});
			assert.notEqual(first, second);
		});

		it('keeps hashing when a handle does not resolve to a file', () => {
			const code = { [RED]: imageCode(HANDLE_ONE) };
			const first = dependencyHash(code, {});
			const second = dependencyHash(code, {});
			assert.equal(first, second);
			assert.match(first, /^[0-9a-f]{64}$/);
		});

		describe('CSS modules (#17704)', () => {
			const tmpDir = mkdtempSync(join(tmpdir(), 'astro-css-test-'));
			after(() => rmSync(tmpDir, { recursive: true, force: true }));

			it('changes when a CSS file on disk is modified', () => {
				const cssPath = join(tmpDir, 'global.css');
				writeFileSync(cssPath, 'body { color: red; }');
				const first = dependencyHash({ [cssPath]: '' }, {});

				writeFileSync(cssPath, 'body { color: blue; }');
				const second = dependencyHash({ [cssPath]: '' }, {});

				assert.notEqual(first, second);
			});

			it('is stable for an unchanged CSS file', () => {
				const cssPath = join(tmpDir, 'styles.css');
				writeFileSync(cssPath, 'body { color: green; }');

				const first = dependencyHash({ [cssPath]: '' }, {});
				const second = dependencyHash({ [cssPath]: '' }, {});

				assert.equal(first, second);
			});
		});

		describe('CSS preprocessor partials (#17974)', () => {
			it('is stable when compiled CSS assets are emitted with different handles', () => {
				const cssId = '/project/src/styles/global.css';
				const first = dependencyHash(
					{ [cssId]: '' },
					{ [HANDLE_ONE]: '_astro/red.aaaa.png' },
					[cssId],
					{
						transforms: { [cssId]: `body { background: url(__VITE_ASSET__${HANDLE_ONE}__); }` },
					},
				);
				const second = dependencyHash(
					{ [cssId]: '' },
					{ [HANDLE_TWO]: '_astro/red.aaaa.png' },
					[cssId],
					{
						transforms: { [cssId]: `body { background: url(__VITE_ASSET__${HANDLE_TWO}__); }` },
					},
				);
				assert.equal(first, second);
			});

			it('changes when compiled CSS output changes even if entry file is unchanged', () => {
				const scssId = '/project/src/styles/global.scss';
				// The entry file stays the same between builds; only the
				// preprocessor output (representing a changed Sass partial) differs.
				const first = dependencyHash({ [scssId]: '' }, {}, [scssId], {
					transforms: { [scssId]: 'body { color: red; }\nh1 { font-weight: 700; }' },
				});
				const second = dependencyHash({ [scssId]: '' }, {}, [scssId], {
					transforms: { [scssId]: 'body { color: blue; }\nh1 { font-weight: 700; }' },
				});
				assert.notEqual(first, second);
			});

			it('is stable when compiled CSS output is unchanged', () => {
				const scssId = '/project/src/styles/global.scss';
				const compiled = 'body { color: red; }\nh1 { font-weight: 700; }';
				const first = dependencyHash({ [scssId]: '' }, {}, [scssId], {
					transforms: { [scssId]: compiled },
				});
				const second = dependencyHash({ [scssId]: '' }, {}, [scssId], {
					transforms: { [scssId]: compiled },
				});
				assert.equal(first, second);
			});

			it('prefers compiled CSS over raw source file on disk', () => {
				const tmpDir2 = mkdtempSync(join(tmpdir(), 'astro-scss-test-'));
				try {
					const scssPath = join(tmpDir2, 'global.scss');
					// Raw file stays the same across both calls
					writeFileSync(scssPath, '@use "partial";\nh1 { font-weight: 700; }');
					const first = dependencyHash({ [scssPath]: '' }, {}, [scssPath], {
						transforms: { [scssPath]: 'body { color: red; }\nh1 { font-weight: 700; }' },
					});
					const second = dependencyHash({ [scssPath]: '' }, {}, [scssPath], {
						transforms: { [scssPath]: 'body { color: blue; }\nh1 { font-weight: 700; }' },
					});
					assert.notEqual(first, second);
				} finally {
					rmSync(tmpDir2, { recursive: true, force: true });
				}
			});
			it('filters transform to CSS ids and reads compiled CSS from module meta', () => {
				const internals = {
					pagesByViteID: new Map([[PAGE_ID, { component: COMPONENT }]]),
				} as any;
				const plugin = pluginIncremental(internals, ROOT) as any;
				assert.ok(plugin.transform?.filter?.id instanceof RegExp);
				assert.equal(plugin.transform.filter.id.test('/project/src/styles/app.scss'), true);
				assert.equal(plugin.transform.filter.id.test('/project/src/content/post.mdx'), false);
				assert.equal(plugin.transform.filter.id.test('/project/src/pages/index.astro'), false);

				const scssId = '/project/src/styles/cached.scss';
				const fromTransform = dependencyHash({ [scssId]: '' }, {}, [scssId], {
					transforms: { [scssId]: 'body { color: teal; }' },
				});
				const fromCachedMeta = dependencyHash({ [scssId]: '' }, {}, [scssId], {
					metaByModule: { [scssId]: { astroIncrementalCompiledCss: 'body { color: teal; }' } },
				});
				assert.equal(fromCachedMeta, fromTransform);
			});

			describe('content prune metadata collection', () => {
				it('extracts direct imports, own astro islands/scripts, and classifies shared vs content-only files', () => {
					const tmpDir = mkdtempSync(join(tmpdir(), 'astro-prune-meta-'));
					try {
						const mdxFile = join(tmpDir, 'post.mdx').replaceAll('\\', '/');
						const compFile = join(tmpDir, 'Card.astro').replaceAll('\\', '/');
						const imgFile = join(tmpDir, 'pic.png').replaceAll('\\', '/');
						const otherPageFile = join(tmpDir, 'other-page.astro').replaceAll('\\', '/');
						writeFileSync(mdxFile, '# Post');
						writeFileSync(compFile, '<div>card</div>');
						writeFileSync(imgFile, 'png');
						writeFileSync(otherPageFile, '<script>console.log("other")</script>');

						const propagatedId = `${mdxFile}?${PROPAGATED_ASSET_FLAG}`;
						const modules = new Map([
							[propagatedId, moduleInfo(propagatedId, { importedIds: [mdxFile] })],
							[
								mdxFile,
								moduleInfo(mdxFile, {
									code: 'import Card from "./Card.astro";\nimport pic from "./pic.png";\nexport default function Content() {}',
									importedIds: [compFile, imgFile],
									importers: [propagatedId],
									meta: {
										astro: {
											hydratedComponents: [
												{ exportName: 'default', specifier: '@/Widget', resolvedPath: '@/Widget' },
											],
											clientOnlyComponents: [],
											scripts: [{ stage: 'page', children: 'console.log("post")' }],
											serverComponents: [],
										},
									},
								}),
							],
							[imgFile, moduleInfo(imgFile, { importers: [mdxFile] })],
							[compFile, moduleInfo(compFile, { importers: [mdxFile] })],
							[otherPageFile, moduleInfo(otherPageFile)],
						]);

						const internals = { pagesByViteID: new Map() } as any;
						const plugin = pluginIncremental(
							internals,
							pathToFileURL(tmpDir.endsWith(sep) ? tmpDir : tmpDir + sep),
						) as any;
						plugin.generateBundle.call({
							environment: { name: 'prerender' },
							getModuleIds: () => modules.keys(),
							getModuleInfo: (id: string) => modules.get(id) ?? null,
							getFileName: () => '',
							parse: parseAst,
						});

						const built = internals.builtContentPruneData;
						assert.ok(built);
						const entry = built.entries.get('post.mdx');
						assert.ok(entry);
						assert.deepEqual(
							entry.features.sort(),
							[`h:@/Widget\0default`, `i:${compFile}\0default`, `i:${imgFile}\0default`].sort(),
						);
						assert.equal(built.pinnedEntries.has('post.mdx'), true);
						assert.equal(built.sharedFilePaths.has(compFile), true);
						assert.equal(built.sharedFilePaths.has(otherPageFile), true);
						assert.equal(built.sharedFilePaths.has(imgFile), true);
						assert.equal(built.sharedFilePaths.has(mdxFile), false);
					} finally {
						rmSync(tmpDir, { recursive: true, force: true });
					}
				});

				it('orders shared prerender CSS chunks bottom-up and replays them via codeSplitting.groups', () => {
					const compLeaf = '/project/src/components/Leaf.astro';
					const cssLeaf = `${compLeaf}?astro&type=style&index=0&lang.css`;
					const compParent = '/project/src/components/Parent.astro';
					const cssParent = `${compParent}?astro&type=style&index=0&lang.css`;
					const modules = new Map([
						[compLeaf, moduleInfo(compLeaf, { importedIds: [cssLeaf] })],
						[cssLeaf, moduleInfo(cssLeaf, { importers: [compLeaf] })],
						[compParent, moduleInfo(compParent, { importedIds: [compLeaf, cssParent] })],
						[cssParent, moduleInfo(cssParent, { importers: [compParent] })],
					]);
					// Parent's name ("AParent") sorts alphabetically before Leaf ("ZLeaf"), but Parent
					// imports Leaf, so bottom-up order must emit Leaf first.
					const bundle = {
						'chunks/AParent.mjs': {
							type: 'chunk',
							name: 'AParent',
							isEntry: false,
							isDynamicEntry: false,
							imports: ['chunks/ZLeaf.mjs'],
							modules: { [compParent]: {}, [cssParent]: {} },
							viteMetadata: { importedCss: new Set(['_astro/AParent.aaaa.css']) },
						},
						'chunks/ZLeaf.mjs': {
							type: 'chunk',
							name: 'ZLeaf',
							isEntry: false,
							isDynamicEntry: false,
							imports: [],
							modules: { [compLeaf]: {}, [cssLeaf]: {} },
							viteMetadata: { importedCss: new Set(['_astro/ZLeaf.bbbb.css']) },
						},
					};

					const internals = { pagesByViteID: new Map() } as any;
					const plugin = pluginIncremental(internals, ROOT) as any;
					plugin.generateBundle.call(
						{
							environment: { name: 'prerender' },
							getModuleIds: () => modules.keys(),
							getModuleInfo: (id: string) => modules.get(id) ?? null,
							getFileName: () => '',
						},
						{},
						bundle,
					);

					const recorded = internals.builtContentPruneData.prerenderCssChunks;
					assert.deepEqual(recorded, [
						{ name: 'ZLeaf', modules: [compLeaf, cssLeaf].sort() },
						{ name: 'AParent', modules: [compParent, cssParent].sort() },
					]);

					const prunedInternals = {
						pagesByViteID: new Map(),
						contentPrunePlan: {
							prunedEntries: new Set(['src/content/docs/a.mdx']),
							previousCache: { prerenderCssChunks: recorded },
						},
					} as any;
					const prunedPlugin = pluginIncremental(prunedInternals, ROOT) as any;
					const outputOpts: Record<string, any> = {};
					prunedPlugin.outputOptions.call({ environment: { name: 'prerender' } }, outputOpts);
					assert.equal(outputOpts.codeSplitting.groups.length, 2);
					assert.equal(outputOpts.codeSplitting.groups[0].name, 'ZLeaf');
					assert.equal(outputOpts.codeSplitting.groups[0].test(cssLeaf), true);
					assert.equal(outputOpts.codeSplitting.groups[1].name, 'AParent');
					assert.equal(outputOpts.codeSplitting.groups[1].test(cssParent), true);
				});

				it('tracks direct named and relative imports per entry for anchoring', () => {
					const projectFs = resolve('/project');
					const projectPosix = projectFs.replaceAll('\\', '/');
					const projectRoot = pathToFileURL(projectFs.endsWith(sep) ? projectFs : projectFs + sep);
					const postA = `${projectPosix}/src/content/docs/a.mdx`;
					const postB = `${projectPosix}/src/content/docs/b.mdx`;
					const postNested = `${projectPosix}/src/content/docs/sub/c.mdx`;
					const postEmpty = `${projectPosix}/src/content/docs/empty.mdx`;
					const modules = new Map([
						[
							`${postA}?${PROPAGATED_ASSET_FLAG}`,
							moduleInfo(`${postA}?${PROPAGATED_ASSET_FLAG}`, { importedIds: [postA] }),
						],
						[
							`${postB}?${PROPAGATED_ASSET_FLAG}`,
							moduleInfo(`${postB}?${PROPAGATED_ASSET_FLAG}`, { importedIds: [postB] }),
						],
						[
							`${postNested}?${PROPAGATED_ASSET_FLAG}`,
							moduleInfo(`${postNested}?${PROPAGATED_ASSET_FLAG}`, { importedIds: [postNested] }),
						],
						[
							`${postEmpty}?${PROPAGATED_ASSET_FLAG}`,
							moduleInfo(`${postEmpty}?${PROPAGATED_ASSET_FLAG}`, { importedIds: [postEmpty] }),
						],
						[
							postA,
							moduleInfo(postA, {
								code: 'import { CompA } from "~/components";\nimport Card from "../../components/Card.astro";',
							}),
						],
						[
							postB,
							moduleInfo(postB, {
								code: 'import { CompB } from "~/components";',
							}),
						],
						[
							postNested,
							moduleInfo(postNested, {
								code: 'import Card from "../../../components/Card.astro";',
							}),
						],
						[
							postEmpty,
							moduleInfo(postEmpty, {
								code: 'import {} from "~/components";',
							}),
						],
					]);

					const internals = { pagesByViteID: new Map() } as any;
					const plugin = pluginIncremental(internals, projectRoot) as any;
					plugin.generateBundle.call({
						environment: { name: 'prerender' },
						getModuleIds: () => modules.keys(),
						getModuleInfo: (id: string) => modules.get(id) ?? null,
						getFileName: () => '',
						parse: parseAst,
					});

					const cardPath = `${projectPosix}/src/components/Card.astro`;
					assert.deepEqual(
						internals.builtContentPruneData.entries.get('src/content/docs/a.mdx').features,
						['i:~/components\0CompA', `i:${cardPath}\0default`],
					);
					assert.deepEqual(
						internals.builtContentPruneData.entries.get('src/content/docs/b.mdx').features,
						['i:~/components\0CompB'],
					);
					assert.deepEqual(
						internals.builtContentPruneData.entries.get('src/content/docs/sub/c.mdx').features,
						[`i:${cardPath}\0default`],
					);
					assert.deepEqual(
						internals.builtContentPruneData.entries.get('src/content/docs/empty.mdx').features,
						['i:~/components'],
					);
				});
			});
		});
	});
});
