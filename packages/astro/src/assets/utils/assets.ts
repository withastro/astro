import type { Environment, Rolldown } from 'vite';

type EmitFileOptions = Parameters<Rolldown.PluginContext['emitFile']>[0];

// WeakMap keyed by Environment objects to track emitted asset handles
// Using WeakMap ensures automatic cleanup when environments are garbage collected
const assetHandlesByEnvironment = new WeakMap<Environment, Set<string>>();

/**
 * Gets or creates the handle set for an environment
 */
export function getHandles(env: Environment): Set<string> {
	let handles = assetHandlesByEnvironment.get(env);
	if (!handles) {
		handles = new Set();
		assetHandlesByEnvironment.set(env, handles);
	}
	return handles;
}

/**
 * Resets the handle tracking for an environment.
 * Called at the start of each build.
 */
export function resetHandles(env: Environment): void {
	assetHandlesByEnvironment.set(env, new Set());
}

/**
 * Emit a client asset and track it for later movement to the client directory.
 * Use this instead of pluginContext.emitFile for assets that should
 * be moved from the server/prerender directory to the client directory.
 *
 * Note: The pluginContext is typed as Rolldown.PluginContext for compatibility
 * with content entry types, but in practice it will always have the `environment`
 * property when running in Vite.
 */
export function emitClientAsset(
	pluginContext: Rolldown.PluginContext,
	options: EmitFileOptions,
): string {
	const env = (pluginContext as Rolldown.PluginContext & { environment: Environment }).environment;
	const handle = pluginContext.emitFile(options);

	const handles = getHandles(env);
	handles.add(handle);

	return handle;
}

export const ASSETS_ESM_PLUGIN_NAME = 'astro:assets:esm';

export interface AssetsPluginApi {
	markReferenced(fsPath: string): void;
	readonly referencedImages: ReadonlySet<string>;
	/** Maps a source image path to every source image path emitted to the same output file. */
	readonly sharedImageFiles: ReadonlyMap<string, ReadonlySet<string>>;
	/**
	 * Output file names of images emitted by the prerender environment, mapped to the source
	 * paths that produced them. Only images whose `src` reads are tracked are included.
	 */
	readonly prerenderImageFiles: ReadonlyMap<string, ReadonlySet<string>>;
}

export function getAssetsPluginApi(
	plugins: readonly { name: string; api?: any }[] | undefined,
): AssetsPluginApi | undefined {
	return plugins?.find((plugin) => plugin.name === ASSETS_ESM_PLUGIN_NAME)?.api;
}

/** Keeps an image's original file in the build output, as if its `src` had been read. */
export function markImageReferenced(pluginContext: Rolldown.PluginContext, fsPath: string): void {
	const env = (pluginContext as Rolldown.PluginContext & { environment?: Environment }).environment;
	getAssetsPluginApi(env?.config.plugins)?.markReferenced(fsPath);
}
