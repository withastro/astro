import { fileURLToPath } from 'node:url';
import {
	preprocessStyles,
	transform,
	type TransformOptions,
	type TransformResult,
} from '@astrojs/compiler-rs';
import type { ResolvedConfig } from 'vite';
import type { AstroError } from '@astrojs/runtime/_internal/core/errors/errors.js';
import { AggregateError, CompilerError } from '@astrojs/runtime/_internal/core/errors/errors.js';
import { AstroErrorData } from '@astrojs/runtime/_internal/core/errors/index.js';
import { resolvePath } from '@astrojs/internal-helpers/mdx';
import { normalizePath } from '../vite-id.js';
import {
	createStylePreprocessor,
	type PartialCompileCssResult,
} from '../../../core/compile/style.js';
import type { CompileCssResult } from '../../../core/compile/types.js';

/**
 * The project configuration the compiler reads. `AstroConfig` satisfies it.
 */
export interface CompileConfig {
	root: URL;
	site?: string;
	base: string;
	compressHTML: boolean | 'jsx';
	scopedStyleStrategy: 'where' | 'class' | 'attribute';
	devToolbar: { enabled: boolean };
}

export interface CompileProps {
	astroConfig: CompileConfig;
	viteConfig: ResolvedConfig;
	toolbarEnabled: boolean;
	filename: string;
	source: string;
	inlineComponentAssets?: boolean;
	/**
	 * Module that compiled components import their runtime from.
	 *
	 * @default '@astrojs/runtime/compiler-runtime'
	 */
	internalURL?: string;
	/**
	 * Stylesheet imported by components that use built-in `transition:animate` animations.
	 *
	 * @default '@astrojs/vite-plugin-astro/components/viewtransitions.css'
	 */
	transitionsAnimationURL?: string;
	/**
	 * Whether builds emit the component filename relative to the project root, matching the
	 * manifest keys of Astro 7.5 and later. When `false`, builds emit the absolute filename.
	 *
	 * @default true
	 */
	rootRelativeIds?: boolean;
}

export interface CompileResult extends Omit<TransformResult, 'css'> {
	css: CompileCssResult[];
}

export async function compile({
	astroConfig,
	viteConfig,
	toolbarEnabled,
	filename,
	source,
	inlineComponentAssets,
	internalURL = '@astrojs/runtime/compiler-runtime',
	transitionsAnimationURL = '@astrojs/vite-plugin-astro/components/viewtransitions.css',
	rootRelativeIds = true,
}: CompileProps): Promise<CompileResult> {
	const cssPartialCompileResults: PartialCompileCssResult[] = [];
	const cssTransformErrors: AstroError[] = [];
	let transformResult: TransformResult;

	// In builds, the compiler emits the filename as string literals (the component
	// `moduleId`, `createMetadata` argument, and script/style ids) that are looked up in
	// the manifest, whose keys are stored relative to the project root. Passing a
	// root-relative filename makes those literals match, while leaving user-authored
	// strings untouched. The `file` and `url` exports and the component `resolvedPath`
	// metadata stay absolute: the former is a public value, the latter keys runtime
	// lookups against the build module graph.
	const isBuild = viteConfig.command === 'build';
	const emittedFilename =
		isBuild && rootRelativeIds ? normalizeFilename(filename, astroConfig.root) : filename;

	try {
		const preprocessedStyles = await preprocessStyles(
			source,
			createStylePreprocessor({
				filename,
				viteConfig,
				astroConfig,
				cssPartialCompileResults,
				cssTransformErrors,
			}),
		);

		const transformOptions: TransformOptions & { inlineComponentAssets?: boolean } = {
			compact: astroConfig.compressHTML,
			filename: emittedFilename,
			inlineComponentAssets,
			// Only the scope hash ignores root casing. `emittedFilename` must keep the exact-case
			// check: the build manifest keys it is looked up against are relativized with an exact
			// (case-sensitive) root match, so both have to agree.
			normalizedFilename: normalizeFilename(filename, astroConfig.root, isCaseInsensitiveFs),
			sourcemap: 'both',
			internalURL,
			// TODO: remove in Astro v8
			astroGlobalArgs: JSON.stringify(astroConfig.site),
			scopedStyleStrategy: astroConfig.scopedStyleStrategy,
			resultScopedSlot: true,
			transitionsAnimationURL,
			// Source annotations only serve the dev toolbar. Vitest also runs Vite in `serve`,
			// so skip them in `test` mode to keep rendered markup (e.g. from the Container API)
			// free of machine-specific paths. See https://github.com/withastro/astro/issues/18162
			annotateSourceFile:
				viteConfig.command === 'serve' &&
				viteConfig.mode !== 'test' &&
				astroConfig.devToolbar &&
				astroConfig.devToolbar.enabled &&
				toolbarEnabled,
			preprocessedStyles,
			resolvePath(specifier) {
				return resolvePath(specifier, filename);
			},
		};
		transformResult = transform(source, transformOptions);
	} catch (err: any) {
		// The compiler should be able to handle errors by itself, however
		// for the rare cases where it can't let's directly throw here with as much info as possible
		throw new CompilerError({
			...AstroErrorData.UnknownCompilerError,
			message: err.message ?? 'Unknown compiler error',
			stack: err.stack,
			location: {
				file: filename,
			},
		});
	}

	handleCompileResultErrors(filename, transformResult, cssTransformErrors);

	return {
		...transformResult,
		css: transformResult.css.map((code, i) => ({
			...cssPartialCompileResults[i],
			code,
		})),
	};
}

function handleCompileResultErrors(
	filename: string,
	result: TransformResult,
	cssTransformErrors: AstroError[],
) {
	const compilerError = result.diagnostics.find((diag) => diag.severity === 'error');

	if (compilerError) {
		throw new CompilerError({
			name: 'CompilerError',
			message: compilerError.text,
			location: {
				line: compilerError.labels[0].line,
				column: compilerError.labels[0].column,
				file: filename,
			},
			hint: compilerError.hint,
		});
	}

	switch (cssTransformErrors.length) {
		case 0:
			break;
		case 1: {
			throw cssTransformErrors[0];
		}
		default: {
			throw new AggregateError({
				...cssTransformErrors[0],
				errors: cssTransformErrors,
			});
		}
	}
}

// Default filesystems on Windows and macOS are case-insensitive.
const isCaseInsensitiveFs = process.platform === 'win32' || process.platform === 'darwin';

function normalizeFilename(filename: string, root: URL, ignoreRootCase = false) {
	const normalizedFilename = normalizePath(filename);
	const normalizedRoot = normalizePath(fileURLToPath(root));
	// The scope hash is derived from this root-relative path. On case-insensitive filesystems the
	// root may be typed with a different case than the on-disk path Vite resolves ids to, so compare
	// the prefix case-insensitively there to keep the hash stable. The prefix is cut to the root length
	// before lowercasing, because `toLowerCase()` can change a string length (e.g. "İ").
	// See https://github.com/withastro/astro/issues/18841
	const prefix = normalizedFilename.slice(0, normalizedRoot.length);
	if (
		prefix === normalizedRoot ||
		(ignoreRootCase && prefix.toLowerCase() === normalizedRoot.toLowerCase())
	) {
		return normalizedFilename.slice(normalizedRoot.length - 1);
	} else {
		return normalizedFilename;
	}
}
