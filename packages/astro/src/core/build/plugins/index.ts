import type { Plugin as VitePlugin } from 'vite';
import { vitePluginActionsBuild } from '../../../actions/vite-plugin-actions.js';
import { astroHeadBuildPlugin } from '../../../vite-plugin-head/index.js';
import type { BuildInternals } from '../internal.js';
import type { StaticBuildOptionsInput } from '../types.js';
import { pluginAnalyzer } from './plugin-analyzer.js';
import { pluginComponentEntry } from './plugin-component-entry.js';
import { pluginCSS } from './plugin-css.js';
import { pluginCssTargetLowering } from './plugin-css-target-lowering.js';
import { pluginEsbuildCheck } from './plugin-esbuild-check.js';
import { pluginInternals } from './plugin-internals.js';
import { pluginMiddleware } from './plugin-middleware.js';
import { pluginNativeExternals } from './plugin-native-externals.js';
import { pluginPrerender } from './plugin-prerender.js';
import { pluginScripts } from './plugin-scripts.js';
import { pluginSSR } from './plugin-ssr.js';
import { pluginChunkImports } from './plugin-chunk-imports.js';
import { pluginIncremental } from './plugin-incremental.js';
import { pluginNoop } from './plugin-noop.js';
import { vitePluginSSRAssets } from '../vite-plugin-ssr-assets.js';
import { pluginImageServiceEntry } from '../image-service.js';

export function getAllBuildPlugins(
	internals: BuildInternals,
	options: StaticBuildOptionsInput,
): Array<VitePlugin | VitePlugin[] | undefined> {
	return [
		pluginComponentEntry(internals),
		pluginAnalyzer(internals),
		pluginInternals(options, internals),
		pluginMiddleware(internals),
		pluginNativeExternals(),
		vitePluginActionsBuild(internals),
		pluginCssTargetLowering(),
		pluginEsbuildCheck(),
		...pluginCSS(options, internals),
		astroHeadBuildPlugin(internals),
		pluginPrerender(options, internals),
		pluginScripts(internals),
		...pluginSSR(options, internals),
		pluginNoop(),
		vitePluginSSRAssets(internals),
		pluginChunkImports(options),
		pluginImageServiceEntry(),
		options.settings.config.experimental.incrementalBuild
			? pluginIncremental(internals, options.settings.config.root)
			: undefined,
	].filter(Boolean);
}
