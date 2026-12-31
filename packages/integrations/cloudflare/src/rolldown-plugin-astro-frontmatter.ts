import { readFile } from 'node:fs/promises';
import type { Plugin } from 'vite';

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---/;

// Matches static import declarations (single-line and multiline).
// Used to hoist imports to module scope when wrapping frontmatter in a function.
const IMPORT_STMT_RE = /^\s*import\b[\s\S]*?(?:from\s+['"][^'"]*['"]|['"][^'"]*['"]);?\s*$/gm;

// Matches `export { a }`, `export { a } from 'b'` and `export * from 'b'`, capturing the
// `type` modifier, the names in braces and the source specifier. The lookbehind finds a
// statement boundary: the start of a line, or the end of a statement, block or comment on the
// same line.
const EXPORT_LIST_RE =
	/(?<=(?:^|[;}]|\*\/)\s*)export\s*(type\s*)?(?:\{([^}]*)\}|\*(?:\s*as\s+[\w$]+)?)(?:\s*from\s*(['"][^'"]*['"]))?[ \t]*;?/gm;

// Matches the `export` modifier of a declaration such as `export const prerender = false`.
const EXPORT_MODIFIER_RE =
	/(?<=(?:^|[;}]|\*\/)\s*)export\s+(?=(?:const|let|var|async|function|class|abstract|type|interface|enum|declare)\b)/gm;

// Matches a type-only name in an export list, such as `type A`. In `type as b`, `type` is the name
// of a value.
const TYPE_ONLY_NAME_RE = /^\s*type\s+(?!as\b)[\w$]/;

function isImportExpression(code: string): boolean {
	let index = code.indexOf('import') + 'import'.length;
	while (index < code.length) {
		if (/\s/.test(code[index])) {
			index++;
			continue;
		}
		if (code.startsWith('/*', index)) {
			const commentEnd = code.indexOf('*/', index + 2);
			if (commentEnd === -1) return true;
			index = commentEnd + 2;
			continue;
		}
		if (code.startsWith('//', index)) {
			const lineBreak = code.slice(index + 2).search(/[\r\n]/);
			if (lineBreak === -1) return true;
			index += lineBreak + 3;
			continue;
		}
		return code[index] === '.' || code[index] === '(' || code[index] === ':';
	}
	return true;
}

/**
 * Wraps frontmatter code in an async function so that top-level `return`
 * statements are valid syntax for the bundler's parser. Static import
 * declarations are hoisted above the function since they must remain at
 * module scope for the dep scanner to discover them.
 *
 * `export` is also only valid at module scope. Exported declarations stay in the
 * function without the modifier, and re-exports become side-effect imports of
 * the same source, since the scan only needs the specifiers. Type-only re-exports
 * are dropped because their source is never loaded at runtime.
 */
export function wrapFrontmatter(code: string): string {
	const imports: string[] = [];
	const body = code
		.replace(IMPORT_STMT_RE, (match) => {
			if (isImportExpression(match)) return match;
			imports.push(match.trim());
			return '';
		})
		.replace(EXPORT_LIST_RE, (_match, type?: string, names?: string, source?: string) => {
			const typeOnly =
				type ||
				names
					?.replace(/,\s*$/, '')
					.split(',')
					.every((name) => TYPE_ONLY_NAME_RE.test(name));
			if (source && !typeOnly) imports.push(`import ${source};`);
			return '';
		})
		.replace(EXPORT_MODIFIER_RE, '');
	return (
		imports.join('\n') +
		(imports.length ? '\n' : '') +
		'async function __astro__() {\n' +
		body +
		'\n}'
	);
}

/**
 * A Rolldown plugin that extracts frontmatter from .astro files during
 * dependency optimization scanning. This allows Vite to discover imports
 * in the server-side frontmatter code.
 */
export function rolldownAstroFrontmatterScanPlugin(): Plugin {
	return {
		name: 'astro-frontmatter-scan',
		async load(id) {
			if (!id.endsWith('.astro')) return;

			let code: string;
			try {
				code = await readFile(id, 'utf-8');
			} catch {
				// Ignore read errors, return empty with a default export
				return { code: 'export default {}', moduleType: 'ts' };
			}

			// Extract frontmatter content between --- markers
			const frontmatterMatch = FRONTMATTER_RE.exec(code);
			if (frontmatterMatch) {
				// Wrap the frontmatter in a function so `return` is valid syntax,
				// and hoist imports to module scope for the dep scanner.
				const contents = wrapFrontmatter(frontmatterMatch[1]);

				// Append `export default {}` so that default imports of .astro files
				// resolve correctly during the dep scan.
				return {
					code: contents + '\nexport default {}',
					moduleType: 'ts',
				};
			}

			// No frontmatter, return empty with a default export
			return { code: 'export default {}', moduleType: 'ts' };
		},
	};
}
