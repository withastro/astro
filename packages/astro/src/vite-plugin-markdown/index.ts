import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isFrontmatterValid } from '@astrojs/internal-helpers/frontmatter';
import type { MarkdownRenderer } from '@astrojs/internal-helpers/markdown';
import type { Plugin } from 'vite';
import {
	type CollectionFilesApi,
	COLLECTION_FILES_PLUGIN_NAME,
} from '@astrojs/internal-helpers/collections';
import { MARKDOWN_CONTENT_ENTRY_FLAG } from '../content/consts.js';
import { hasContentFlag, safeParseFrontmatter } from '../content/utils.js';
import { AstroError, AstroErrorData } from '@astrojs/runtime/_internal/core/errors/index.js';
import type { AstroLogger } from '@astrojs/vite-plugin-router/_internal/core/logger/core.js';
import { isMarkdownFile, isPage } from '../core/util.js';
import { normalizePath } from '@astrojs/vite-plugin-router/_internal/core/viteUtils.js';
import { shorthash } from '@astrojs/runtime/_internal/server/shorthash.js';
import type { AstroSettings } from '../types/astro.js';
import { createDefaultAstroMetadata } from '@astrojs/vite-plugin-astro/_internal/vite-plugin-astro/metadata.js';
import {
	getFileInfo,
	specialQueriesRE,
} from '@astrojs/vite-plugin-astro/_internal/vite-plugin-utils/index.js';
import { getMarkdownCodeForImages, type MarkdownImagePath } from './images.js';
import { SUPPORTED_MARKDOWN_FILE_EXTENSIONS } from '../core/constants.js';

interface AstroPluginOptions {
	settings: AstroSettings;
	logger: AstroLogger;
}

const astroServerRuntimeModulePath = normalizePath(
	fileURLToPath(new URL('../runtime/server/index.js', import.meta.url)),
);

const astroErrorModulePath = normalizePath(
	fileURLToPath(import.meta.resolve('@astrojs/runtime/_internal/core/errors/index.js')),
);

export default function markdown({ settings, logger }: AstroPluginOptions): Plugin {
	let renderer: Promise<MarkdownRenderer> | undefined;
	let collectionFiles: CollectionFilesApi | undefined;

	return {
		enforce: 'pre',
		name: 'astro:markdown',
		configResolved(resolved) {
			collectionFiles = resolved.plugins.find(
				(plugin) => plugin.name === COLLECTION_FILES_PLUGIN_NAME,
			)?.api;
		},
		buildEnd() {
			renderer = undefined;
		},
		resolveId: {
			filter: {
				// Do not match sources that start with /
				id: /^[^/]/,
			},
			async handler(source, importer, options) {
				if (importer?.split('?')[0].endsWith('.md')) {
					let resolved = await this.resolve(source, importer, options);
					if (!resolved) resolved = await this.resolve('./' + source, importer, options);
					return resolved;
				}
			},
		},
		// Why not the "transform" hook instead of "load" + readFile?
		// A: Vite transforms all "import.meta.env" references to their values before
		// passing to the transform hook. This lets us get the truly raw value
		// to escape "import.meta.env" ourselves.
		load: {
			filter: {
				id: {
					// Matches .md, .markdown, .md?, .markdown? etc
					include: new RegExp(
						`\\.(${SUPPORTED_MARKDOWN_FILE_EXTENSIONS.map((ext) => ext.slice(1)).join('|')})(\\?|$)`,
					),
					exclude: specialQueriesRE,
				},
			},
			async handler(id) {
				// The id filter also matches file extensions in search params which we do not want.
				// So we check another time, but at least it will run for less ids
				if (!isMarkdownFile(id)) {
					return;
				}
				const { fileId, fileUrl } = getFileInfo(id, settings.config);
				this.addWatchFile?.(fileId);
				const isContentEntry = hasContentFlag(id, MARKDOWN_CONTENT_ENTRY_FLAG);
				if (isContentEntry && collectionFiles?.filePath) {
					this.addWatchFile?.(collectionFiles.filePath);
				}
				const rawFile = await fs.promises.readFile(fileId, 'utf-8');
				const raw = safeParseFrontmatter(rawFile, id);

				const fileURL = pathToFileURL(fileId);

				// Lazily initialize the Markdown renderer
				if (!renderer) {
					const { markdown: md, image } = settings.config;
					renderer = md.processor.createRenderer({
						image,
						syntaxHighlight: md.syntaxHighlight,
						shikiConfig: md.shikiConfig,
						gfm: md.gfm,
						smartypants: md.smartypants,
					});
				}

				const renderResult = await (await renderer).render(raw.content, {
					fileURL,
					frontmatter: raw.frontmatter,
					// Only content collection entries belong to a collection, not pages or direct imports
					collection: isContentEntry ? collectionFiles?.getCollection(fileId) : undefined,
				});

				// Improve error message for invalid astro frontmatter
				if (!isFrontmatterValid(renderResult.metadata.frontmatter)) {
					throw new AstroError(AstroErrorData.InvalidFrontmatterInjectionError);
				}

				let html = renderResult.code;
				const {
					headings,
					localImagePaths: rawLocalImagePaths,
					remoteImagePaths,
					frontmatter,
				} = renderResult.metadata;

				// Add default charset for markdown pages
				const isMarkdownPage = isPage(fileURL, settings);
				const charset = isMarkdownPage ? '<meta charset="utf-8">' : '';

				// Resolve all the extracted images from the content
				const localImagePaths: MarkdownImagePath[] = [];
				for (const imagePath of rawLocalImagePaths) {
					localImagePaths.push({
						raw: imagePath,
						safeName: shorthash(imagePath),
					});
				}

				// `layout` only applies to Markdown pages and direct imports, not content collection entries.
				const layout = hasContentFlag(id, MARKDOWN_CONTENT_ENTRY_FLAG)
					? undefined
					: frontmatter.layout;

				if (frontmatter.setup) {
					logger.warn(
						'markdown',
						`[${id}] Astro now supports MDX! Support for components in ".md" (or alternative extensions like ".markdown") files using the "setup" frontmatter is no longer enabled by default. Migrate this file to MDX.`,
					);
				}

				// The generated `file` export is the public `MarkdownInstance.file`, so it keeps the
				// absolute source path and embeds the build machine's path in the output.
				// TODO: make `file` relative to the project root in Astro 8
				const code = `
				import { unescapeHTML, spreadAttributes, createComponent, render, renderComponent, maybeRenderHead } from ${JSON.stringify(
					astroServerRuntimeModulePath,
				)};
				import { AstroError, AstroErrorData } from ${JSON.stringify(astroErrorModulePath)};
				${layout ? `import Layout from ${JSON.stringify(layout)};` : ''}

				${
					// Only include the code relevant to `astro:assets` if there's images in the file
					localImagePaths.length > 0 || remoteImagePaths.length > 0
						? getMarkdownCodeForImages(localImagePaths, remoteImagePaths, html)
						: `const html = () => ${JSON.stringify(html)};`
				}

				export const frontmatter = ${JSON.stringify(frontmatter)};
				export const file = ${JSON.stringify(fileId)};
				export const url = ${JSON.stringify(fileUrl)};
				export function rawContent() {
					return ${JSON.stringify(raw.content)};
				}
				export async function compiledContent() {
					return await html();
				}
				export function getHeadings() {
					return ${JSON.stringify(headings)};
				}

				export const Content = createComponent((result, _props, slots) => {
					const { layout, ...content } = frontmatter;
					content.file = file;
					content.url = url;

					return ${
						layout
							? `render\`\${renderComponent(result, 'Layout', Layout, {
								file,
								url,
								content,
								frontmatter: content,
								headings: getHeadings(),
								rawContent,
								compiledContent,
								'server:root': true,
							}, {
								'default': () => render\`\${unescapeHTML(html())}\`
							})}\`;`
							: `render\`${charset}\${maybeRenderHead()}\${unescapeHTML(html())}\`;`
					}
				});
				export default Content;
				`;

				return {
					code,
					meta: {
						astro: createDefaultAstroMetadata(),
						vite: {
							lang: 'ts',
						},
					},
				};
			},
		},
	};
}
