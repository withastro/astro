import { fileURLToPath } from 'node:url';
import MagicString from 'magic-string';
import { normalizePath, type Plugin as VitePlugin } from 'vite';
import { removeQueryString } from '../core/path.js';
import { isPage } from '../core/util.js';
import type { AstroSettings } from '../types/astro.js';
import { PAGE_SSR_SCRIPT_ID } from './index.js';
import { isAstroServerEnvironment } from '@astrojs/vite-plugin-router/_internal/environments.js';

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export default function astroScriptsPostPlugin({
	settings,
}: {
	settings: AstroSettings;
}): VitePlugin {
	const hasPageSsrScripts = settings.scripts.some((s) => s.stage === 'page-ssr');
	if (!hasPageSsrScripts) {
		return {
			name: 'astro:scripts:page-ssr',
			enforce: 'post',
		};
	}

	const normalizedPagesDir = normalizePath(
		fileURLToPath(new URL('./pages/', settings.config.srcDir)),
	);
	const pageFilter: RegExp[] = [
		new RegExp(`^${escapeRegExp(normalizedPagesDir)}`),
		...settings.resolvedInjectedRoutes.flatMap((route) => {
			if (!route.resolvedEntryPoint) return [];
			const filename = normalizePath(
				fileURLToPath(new URL(removeQueryString(route.resolvedEntryPoint.toString()))),
			);
			return filename.startsWith(normalizedPagesDir)
				? []
				: [new RegExp(`^${escapeRegExp(filename)}(?:\\?|$)`)];
		}),
	];

	return {
		name: 'astro:scripts:page-ssr',
		enforce: 'post',
		transform: {
			filter: {
				id: pageFilter,
			},
			handler(this, code, id) {
				if (!isAstroServerEnvironment(this.environment)) return;

				const filename = normalizePath(id);
				let fileURL: URL;
				try {
					fileURL = new URL(`file://${filename}`);
				} catch {
					// If we can't construct a valid URL, exit early
					return;
				}

				const fileIsPage = isPage(fileURL, settings);
				if (!fileIsPage) return;

				const s = new MagicString(code, { filename });
				s.prepend(`import '${PAGE_SSR_SCRIPT_ID}';\n`);

				return {
					code: s.toString(),
					map: s.generateMap({ hires: 'boundary' }),
				};
			},
		},
	};
}
