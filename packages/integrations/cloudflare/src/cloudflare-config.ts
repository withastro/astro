import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import type { PluginConfig, WorkerConfig } from '@cloudflare/vite-plugin';
import type { UrlTransformations } from './utils/url-transformations.js';

export const DEFAULT_SESSION_KV_BINDING_NAME = 'SESSION';
export const DEFAULT_IMAGES_BINDING_NAME = 'IMAGES';
export const DEFAULT_ASSETS_BINDING_NAME = 'ASSETS';

/**
 * Compatibility flags that make `AsyncLocalStorage` (`node:async_hooks`)
 * available in workerd.
 */
const ALS_CAPABLE_FLAGS = ['nodejs_als', 'nodejs_compat', 'nodejs_compat_v2'];

/**
 * Returns the compatibility flags for the build-time prerender worker,
 * auto-appending `nodejs_als` when no ALS-capable flag is already present.
 *
 * The prerender worker installs an AsyncLocalStorage-backed render scope (see
 * `utils/prerender-scope.ts`) so concurrent prerender requests attribute
 * incremental-build metadata to the right path; `nodejs_als` makes
 * `node:async_hooks` resolvable in that worker. This only ever shapes the
 * transient build-time prerender worker config — the user's deployed Cloudflare
 * config is untouched.
 */
export function withNodejsAlsFlag(compatibilityFlags: string[] | undefined): string[] {
	const flags = compatibilityFlags ?? [];
	if (flags.some((flag) => ALS_CAPABLE_FLAGS.includes(flag))) {
		return flags;
	}
	return [...flags, 'nodejs_als'];
}

const WRANGLER_CONFIG_FILENAMES = ['wrangler.json', 'wrangler.jsonc', 'wrangler.toml'];

/**
 * Throws when the project still has a Wrangler config but no `cloudflare.config.ts`.
 * The Cloudflare Vite plugin only reads `cloudflare.config.ts`, so without this check
 * the build succeeds with the Wrangler name, bindings, and entrypoint silently dropped.
 */
export function assertWranglerConfigMigrated(root: string): void {
	if (existsSync(join(root, 'cloudflare.config.ts'))) return;
	const wranglerConfig = WRANGLER_CONFIG_FILENAMES.find((file) => existsSync(join(root, file)));
	if (!wranglerConfig) return;
	throw new Error(
		`Found \`${wranglerConfig}\` but no \`cloudflare.config.ts\`. @astrojs/cloudflare no longer reads Wrangler configuration files, so its Worker name, bindings, and entrypoint would be ignored. Run \`npx cf migrate --bundler vite\` to generate \`cloudflare.config.ts\`.`,
	);
}

interface CloudflareConfigOptions {
	envDir?: string;
	mode?: string;
	sessionKVBindingName?: string | undefined;
	needsSessionKVBinding?: boolean;
	imagesBindingName?: string | false | undefined;
	needsWorkerCache?: boolean;
	resolveUrlTransformations?: (() => UrlTransformations) | undefined;
}

function setProcessEnvFromBindings(
	config: WorkerConfig,
	envDir: string | undefined,
	mode: string | undefined,
): void {
	for (const [name, binding] of Object.entries(config.env ?? {})) {
		if (binding.type === 'text') {
			process.env[name] = binding.value;
		} else if (binding.type === 'json') {
			process.env[name] = JSON.stringify(binding.value);
		}
	}

	if (!envDir) return;
	const devVarsPath = [mode ? `.dev.vars.${mode}` : undefined, '.dev.vars']
		.filter((file): file is string => file !== undefined)
		.map((file) => join(envDir, file))
		.find((file) => existsSync(file));
	if (!devVarsPath) return;

	const devVars = parseEnv(readFileSync(devVarsPath, 'utf-8'));
	for (const [name, binding] of Object.entries(config.env ?? {})) {
		if (binding.type === 'secret' && devVars[name] !== undefined) {
			process.env[name] = devVars[name];
		}
	}
}

/**
 * Returns a Cloudflare config customizer that sets up the Astro defaults.
 * Sets the Worker entrypoint and adds bindings for auto-provisioning.
 */
export function cloudflareConfigCustomizer(
	options?: CloudflareConfigOptions,
): NonNullable<PluginConfig['config']> {
	const sessionKVBindingName = options?.sessionKVBindingName ?? DEFAULT_SESSION_KV_BINDING_NAME;
	const needsSessionKVBinding = options?.needsSessionKVBinding ?? true;
	const imagesBindingName =
		options?.imagesBindingName === false
			? undefined
			: (options?.imagesBindingName ?? DEFAULT_IMAGES_BINDING_NAME);
	const needsWorkerCache = options?.needsWorkerCache ?? false;

	return (config) => {
		const { worker } = config;
		setProcessEnvFromBindings(worker, options?.envDir, options?.mode);
		const hasImagesBinding = Object.values(worker.env ?? {}).some(
			(binding) => binding.type === 'images',
		);
		const hasAssetsBinding = Object.values(worker.env ?? {}).some(
			(binding) => binding.type === 'assets',
		);
		const urlTransformations =
			worker.images?.urlTransformations === undefined
				? options?.resolveUrlTransformations?.()
				: undefined;
		return {
			...config,
			worker: {
				...worker,
				entrypoint: worker.entrypoint ?? '@astrojs/cloudflare/entrypoints/server',
				env: {
					...worker.env,
					...(!needsSessionKVBinding || worker.env?.[sessionKVBindingName]
						? {}
						: { [sessionKVBindingName]: { type: 'kv' } }),
					...(!imagesBindingName || hasImagesBinding
						? {}
						: { [imagesBindingName]: { type: 'images' } }),
					...(hasAssetsBinding ? {} : { [DEFAULT_ASSETS_BINDING_NAME]: { type: 'assets' } }),
				},
				// Enable the Worker caching layer when a Cloudflare cache provider is configured
				...(needsWorkerCache && !worker.cache ? { cache: { enabled: true } } : {}),
				...(urlTransformations && {
					images: {
						...worker.images,
						urlTransformations: { enabled: true, ...urlTransformations },
					},
				}),
			},
		};
	};
}
