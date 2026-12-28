import type { Plugin as VitePlugin } from 'vite';
import { ASTRO_VITE_ENVIRONMENT_NAMES } from '../../constants.js';

/**
 * Packages that load a native `.node` binary, which can't be bundled, and that are imported by
 * image services shipped in packages Astro bundles (such as `@astrojs/image-napi`).
 */
const NATIVE_PACKAGES = ['@napi-rs/image'];

/**
 * Keeps native packages external in the prerender environment, resolved from their importer.
 *
 * Vite resolves bare imports from the project root when deciding what to externalize during a
 * build, so a dependency of a bundled package isn't found under strict installs (pnpm) and gets
 * bundled instead. The prerender bundle only ever runs on the machine that built it, so the
 * import is kept as the absolute path it resolves to from its importer.
 */
export function pluginNativeExternals(): VitePlugin {
	return {
		name: '@astro/plugin-native-externals',
		enforce: 'pre',
		applyToEnvironment(environment) {
			return environment.name === ASTRO_VITE_ENVIRONMENT_NAMES.prerender;
		},
		resolveId: {
			filter: { id: new RegExp(`^(${NATIVE_PACKAGES.join('|')})$`) },
			async handler(id, importer, options) {
				const resolved = await this.resolve(id, importer, { ...options, skipSelf: true });
				if (!resolved || resolved.external) return resolved;
				return { id: resolved.id, external: 'absolute' };
			},
		},
	};
}
