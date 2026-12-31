import type { SSRError } from 'astro';
import {
	COLLECTION_FILES_PLUGIN_NAME,
	type CollectionFilesApi,
} from '@astrojs/internal-helpers/collections';
import type { AstroMetadata } from '@astrojs/internal-helpers/markdown';
import type { MarkdownProcessor, MdxRenderer } from 'astro/markdown';
import type { Plugin } from 'vite';
import type { ResolvedMdxOptions } from './index.js';
import { relativizeToRoot, safeParseFrontmatter } from './utils.js';

export interface VitePluginMdxOptions {
	mdxOptions: ResolvedMdxOptions;
	srcDir: URL;
	root?: URL;
	processor: MarkdownProcessor;
}

/**
 * Rewrites the island component paths emitted into the compiled MDX code so they match the
 * relativized manifest keys. Only the paths discovered by the MDX processor are touched, which
 * leaves user-authored strings and the public `file` export untouched. The metadata keeps
 * absolute paths because it keys build-time module graph lookups.
 */
function relativizeComponentPaths(
	code: string,
	astro: AstroMetadata | undefined,
	root: URL,
): string {
	if (!astro) return code;
	const components = [
		...astro.hydratedComponents,
		...astro.clientOnlyComponents,
		...astro.serverComponents,
	];
	for (const component of components) {
		const resolvedPath = relativizeToRoot(component.resolvedPath, root);
		if (resolvedPath !== component.resolvedPath) {
			code = code.replaceAll(JSON.stringify(component.resolvedPath), JSON.stringify(resolvedPath));
		}
	}
	return code;
}

// NOTE: Do not destructure `opts` as we're assigning a reference that will be mutated later
export function vitePluginMdx(opts: VitePluginMdxOptions): Plugin {
	let mdxRenderer: MdxRenderer | undefined;
	let sourcemapEnabled: boolean;
	let collectionFiles: CollectionFilesApi | undefined;

	return {
		name: '@mdx-js/rolldown',
		enforce: 'pre',
		buildEnd() {
			mdxRenderer = undefined;
		},
		configResolved(resolved) {
			sourcemapEnabled = !!resolved.build.sourcemap;
			// Older versions of Astro don't provide the collection of files
			collectionFiles = resolved.plugins.find(
				(plugin) => plugin.name === COLLECTION_FILES_PLUGIN_NAME,
			)?.api;

			// HACK: Remove the `astro:jsx` plugin if defined as we handle the JSX transformation ourselves
			const jsxPluginIndex = resolved.plugins.findIndex((p) => p.name === 'astro:jsx');
			if (jsxPluginIndex !== -1) {
				// @ts-ignore-error ignore readonly annotation
				resolved.plugins.splice(jsxPluginIndex, 1);
			}
		},
		resolveId: {
			filter: {
				// Do not match sources that start with /
				id: /^[^/]/,
			},
			async handler(source, importer, options) {
				if (importer?.endsWith('.mdx')) {
					let resolved = await this.resolve(source, importer, options);
					if (!resolved) resolved = await this.resolve('./' + source, importer, options);
					return resolved;
				}
			},
		},
		transform: {
			filter: {
				id: /\.mdx$/,
			},
			async handler(code, id) {
				const { frontmatter, content } = safeParseFrontmatter(code, id);

				if (collectionFiles?.filePath) {
					this.addWatchFile(collectionFiles.filePath);
				}

				try {
					if (!mdxRenderer) {
						mdxRenderer = await resolveMdxRenderer(opts, sourcemapEnabled);
					}
					const result = await mdxRenderer.process(content, id, frontmatter, {
						// Entries and direct imports of a file share its compiled module, so both see the
						// collection of the file
						collection: collectionFiles?.getCollection(id),
					});
					const compiledCode =
						this.environment?.config.command === 'build' && opts.root
							? relativizeComponentPaths(result.code, result.astroMetadata, opts.root)
							: result.code;
					return {
						code: compiledCode,
						map: result.map ?? null,
						meta: {
							astro: result.astroMetadata,
							// `lang: 'ts'` makes Vite resolve `.js` import specifiers to `.ts` files.
							vite: { lang: 'ts' },
						},
					};
				} catch (e: any) {
					const err: SSRError = e;
					// Surface compile failures as a dedicated MDX error with a source
					// location so the dev overlay can point at the offending file.
					err.name = 'MDXError';
					// Some parser errors (e.g. from oxc) embed line:col only in the
					// message as a "line:col: ..." prefix instead of setting properties.
					let line = e.line;
					let column = e.column;
					if (line == null || column == null) {
						const match = /^(\d+):(\d+):/.exec(e.message);
						if (match) {
							line ??= Number(match[1]);
							column ??= Number(match[2]);
						}
					}
					err.loc = { file: id, line, column };
					// Compiler errors may arrive without a JS stack; capture one here.
					Error.captureStackTrace(err);
					throw err;
				}
			},
		},
	};
}

// The package each built-in processor comes from, so the error can name what to update.
const BUILT_IN_PROCESSOR_PACKAGES: Record<string, string> = {
	satteri: '@astrojs/markdown-satteri',
	unified: '@astrojs/markdown-remark',
};

function mdxUnsupportedMessage(name: string): string {
	const pkg = BUILT_IN_PROCESSOR_PACKAGES[name];
	if (pkg) {
		return `\`${pkg}\` is too old to render \`.mdx\` files. Update it to the latest version:\n  npm install ${pkg}@latest`;
	}
	return `The markdown processor "${name}" does not provide MDX support. Implement \`createMdxRenderer\` on the processor to enable MDX rendering.`;
}

async function resolveMdxRenderer(
	opts: VitePluginMdxOptions,
	sourcemap: boolean,
): Promise<MdxRenderer> {
	const { processor } = opts;

	if (!processor.createMdxRenderer) {
		throw new Error(mdxUnsupportedMessage(processor.name));
	}

	return processor.createMdxRenderer(
		{
			syntaxHighlight: opts.mdxOptions.syntaxHighlight,
			shikiConfig: opts.mdxOptions.shikiConfig,
			gfm: opts.mdxOptions.gfm,
			smartypants: opts.mdxOptions.smartypants,
		},
		{
			optimize: opts.mdxOptions.optimize,
			srcDir: opts.srcDir,
			sourcemap,
		},
	);
}
