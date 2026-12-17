import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mdx from '@astrojs/mdx';
import preact from '@astrojs/preact';
import { defineConfig } from 'astro/config';

const pagesDir = fileURLToPath(new URL('./src/pages/', import.meta.url));
const VIRTUAL_ID = 'virtual:late.css';

/**
 * Mimics UnoCSS global mode: `load` returns the same placeholder for the
 * virtual stylesheet in every build, and `renderChunk` hands the real CSS,
 * generated from `late-<color>` classes used in the pages, to `vite:css-post`.
 */
function lateCss() {
	let resolvedId;
	// `vite:css-post` keeps per-environment state, so look it up by output dir.
	const cssPostByDir = new Map();
	return {
		name: 'test:late-css',
		configResolved(config) {
			resolvedId = path.join(config.root, '__late.css');
			cssPostByDir.set(
				path.resolve(config.root, config.build.outDir),
				config.plugins.find((plugin) => plugin.name === 'vite:css-post'),
			);
		},
		resolveId(id) {
			if (id === VIRTUAL_ID) return resolvedId;
		},
		load(id) {
			if (id === resolvedId) return '#--late-css--{}';
		},
		async renderChunk(_, chunk, options) {
			if (!Object.keys(chunk.modules).includes(resolvedId)) return null;
			const colors = new Set();
			for (const file of fs.readdirSync(pagesDir, { recursive: true })) {
				if (!file.toString().endsWith('.astro')) continue;
				const source = fs.readFileSync(path.join(pagesDir, file.toString()), 'utf-8');
				for (const [, color] of source.matchAll(/late-([a-z]+)/g)) colors.add(color);
			}
			const css = [...colors]
				.sort()
				.map((color) => `.late-${color}{color:${color}}`)
				.join('\n');
			const cssPost = cssPostByDir.get(options.dir);
			const transform = 'handler' in cssPost.transform ? cssPost.transform.handler : cssPost.transform;
			await transform.call(this, css, resolvedId);
			return null;
		},
	};
}

function pageScript() {
	return {
		name: 'test:page-script',
		hooks: {
			'astro:config:setup': ({ injectScript }) => {
				injectScript('page', "import '/src/scripts/global.ts';");
				injectScript('before-hydration', "import '/src/scripts/hydrate.ts';");
			},
		},
	};
}

export default defineConfig({
	integrations: [preact(), mdx(), pageScript()],
	build: { inlineStylesheets: 'never' },
	vite: { plugins: [lateCss()] },
});
