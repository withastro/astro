import { time } from '@astrojs/internal-helpers/timings';
import type { Rolldown } from 'vite';
import { type CompileProps, type CompileResult, compile } from '../core/compile/index.js';
import { type FileInfoConfig, getFileInfo } from '../vite-plugin-utils/index.js';
import type { CompileMetadata } from './types.js';

interface CompileAstroOption {
	compileProps: CompileProps & { astroConfig: FileInfoConfig };
	astroFileToCompileMetadata: Map<string, CompileMetadata>;
}

export interface CompileAstroResult extends Omit<CompileResult, 'map'> {
	map: Rolldown.SourceMapInput;
}

export async function compileAstro({
	compileProps,
	astroFileToCompileMetadata,
}: CompileAstroOption): Promise<CompileAstroResult> {
	const transformResult = await time('astro-compile', compileProps.filename, () =>
		compile(compileProps),
	);

	const { fileId: file, fileUrl: url } = getFileInfo(
		compileProps.filename,
		compileProps.astroConfig,
	);

	// The `file` export is the public `AstroInstance.file`, so it keeps the absolute source
	// path and embeds the build machine's path in the output.
	// TODO: make `file` relative to the project root in Astro 8
	let SUFFIX = '';
	SUFFIX += `\nconst $$file = ${JSON.stringify(file)};\nconst $$url = ${JSON.stringify(
		url,
	)};export { $$file as file, $$url as url };\n`;

	// Add HMR handling in dev mode.
	if (!compileProps.viteConfig.isProduction) {
		let i = 0;
		while (i < transformResult.scripts.length) {
			SUFFIX += `import ${JSON.stringify(`${compileProps.filename}?astro&type=script&index=${i}&lang.ts`)};`;
			i++;
		}
	}

	// Attach compile metadata to map for use by virtual modules
	astroFileToCompileMetadata.set(compileProps.filename, {
		originalCode: compileProps.source,
		css: transformResult.css,
		scripts: transformResult.scripts,
	});

	return {
		...transformResult,
		code: transformResult.code + SUFFIX,
		map: transformResult.map || null,
	};
}
