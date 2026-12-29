import fsMod, { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as clack from '@clack/prompts';
import { assertValidPackageName } from '@astrojs/internal-helpers/cli';
import { diffWords } from 'diff';
import { type ASTNode, builders, generateCode, loadFile, type ProxifiedModule } from 'magicast';
import { getDefaultExportOptions } from 'magicast/helpers';
import { type Agent, detect, resolveCommand } from 'package-manager-detector';
import colors from 'piccolore';
import picomatch from 'picomatch';
import { findMaxSatisfying, isValid, satisfies } from 'verkit';
import {
	loadTSConfig,
	resolveConfig,
	resolveConfigPath,
	resolveRoot,
} from '../../core/config/index.js';
import {
	defaultTSConfig,
	type frameworkWithTSSettings,
	presets,
	updateTSConfigForFramework,
} from '../../core/config/tsconfig.js';
import type { AstroLogger } from '../../core/logger/core.js';
import * as msg from '../../core/messages/runtime.js';
import { printHelp } from '../../core/messages/runtime.js';
import { appendForwardSlash } from '../../core/path.js';
import { ensureProcessNodeEnv, parseNpmName } from '../../core/util.js';
import { eventCliSession, telemetry } from '../../events/index.js';
import type { CommandExecutor } from '../definitions.js';
import { CommandExecutionError } from '../errors.js';
import { exec } from '../exec.js';
import { createLoggerFromFlags, type Flags, flagsToAstroInlineConfig } from '../flags.js';
import { fetchPackageJson, fetchPackageVersions } from '../install-package.js';
import { getCloudflareCompatibilityDate } from './cloudflare.js';
import { getPnpmBuildApproval, getPnpmVersion, type PnpmBuildApproval, runPnpmIn } from './pnpm.js';

const { bold, cyan, dim, green, magenta, red, yellow } = colors;

interface AddOptions {
	flags: Flags;
	commandExecutor: CommandExecutor;
}

interface IntegrationInfo {
	id: string;
	packageName: string;
	integrationName: string;
	/**
	 * Packages to install with their ranges. `hint` marks a range built from the latest published
	 * version, which an exact pin in `package.json` may fall outside of; other ranges are requirements.
	 */
	dependencies: [name: string, version: string, hint?: boolean][];
	type: 'integration' | 'adapter';
}

const ALIASES = new Map([
	['solid', 'solid-js'],
	['tailwindcss', 'tailwind'],
]);

const STUBS = {
	ASTRO_CONFIG: `import { defineConfig } from 'astro/config';\n// https://astro.build/config\nexport default defineConfig({});`,
	TAILWIND_GLOBAL_CSS: `@import "tailwindcss";`,
	SVELTE_CONFIG: `\
import { vitePreprocess } from '@astrojs/svelte';

export default {
	preprocess: vitePreprocess(),
}\n`,
	LIT_NPMRC: `\
# Lit libraries are required to be hoisted due to dependency issues.
public-hoist-pattern[]=*lit*
`,
	CLOUDFLARE_CONFIG: (name: string, compatibilityDate: string) => `\
import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from '@astrojs/cloudflare/entrypoints/server' with { type: 'cf-worker' };

export default defineConfig({
	worker: {
		name: ${JSON.stringify(name)},
		compatibilityDate: ${JSON.stringify(compatibilityDate)},
		compatibilityFlags: ['global_fetch_strictly_public'],
		entrypoint,
		env: {
			ASSETS: bindings.assets(),
		},
		observability: {
			enabled: true,
		},
	},
});
`,
};

const OFFICIAL_ADAPTER_TO_IMPORT_MAP = {
	netlify: '@astrojs/netlify',
	vercel: '@astrojs/vercel',
	cloudflare: '@astrojs/cloudflare',
	node: '@astrojs/node',
} as const;

type OfficialAdapterName = keyof typeof OFFICIAL_ADAPTER_TO_IMPORT_MAP;

export async function add(names: string[], { flags, commandExecutor }: AddOptions) {
	ensureProcessNodeEnv('production');
	const inlineConfig = flagsToAstroInlineConfig(flags);
	const { userConfig } = await resolveConfig(inlineConfig, 'add');
	telemetry.record(eventCliSession('add', userConfig));
	if (flags.help || names.length === 0) {
		printHelp({
			commandName: 'astro add',
			usage: '[...integrations] [...adapters]',
			tables: {
				Flags: [
					['--yes', 'Accept all prompts.'],
					['--help', 'Show this help message.'],
				],
				'UI Frameworks': [
					['react', 'astro add react'],
					['preact', 'astro add preact'],
					['vue', 'astro add vue'],
					['svelte', 'astro add svelte'],
					['solid-js', 'astro add solid-js'],
					['lit', 'astro add lit'],
					['alpinejs', 'astro add alpinejs'],
				],
				'Documentation Frameworks': [['starlight', 'astro add starlight']],
				'SSR Adapters': [
					['netlify', 'astro add netlify'],
					['vercel', 'astro add vercel'],
					['deno', 'astro add deno'],
					['cloudflare', 'astro add cloudflare'],
					['node', 'astro add node'],
				],
				Others: [
					['tailwind', 'astro add tailwind'],
					['mdx', 'astro add mdx'],
					['markdoc', 'astro add markdoc'],
					['partytown', 'astro add partytown'],
					['sitemap', 'astro add sitemap'],
				],
			},
			description: `For more integrations, check out: ${cyan('https://astro.build/integrations')}`,
		});
		return;
	}

	// Some packages might have a common alias! We normalize those here.
	const cwd = inlineConfig.root;
	const logger = createLoggerFromFlags(flags);
	const integrationNames = names.map((name) => (ALIASES.has(name) ? ALIASES.get(name)! : name));
	const integrations = await validateIntegrations(integrationNames, flags, logger);
	const hasCloudflareIntegration = integrations.some(
		(integration) => integration.packageName === OFFICIAL_ADAPTER_TO_IMPORT_MAP.cloudflare,
	);
	let installResult = await tryToInstallIntegrations({ integrations, cwd, flags, logger });
	const rootPath = resolveRoot(cwd);
	const root = pathToFileURL(rootPath);
	// Append forward slash to compute relative paths
	root.href = appendForwardSlash(root.href);

	const rawConfigPath = await resolveConfigPath({
		root: rootPath,
		configFile: inlineConfig.configFile,
		fs: fsMod,
	});
	let configURL = rawConfigPath ? pathToFileURL(rawConfigPath) : undefined;

	if (configURL) {
		logger.debug('add', `Found config at ${configURL}`);
	} else {
		logger.info('add', `Unable to locate a config file, generating one for you.`);
		configURL = new URL('./astro.config.mjs', root);
		await fs.writeFile(fileURLToPath(configURL), STUBS.ASTRO_CONFIG, { encoding: 'utf-8' });
	}

	let packageJson:
		| { type: 'exists'; data: { name: string; dependencies?: any; devDependencies?: any } }
		| { type: 'unknown' }
		| { type: 'does-not-exist' } = { type: 'unknown' };

	async function getPackageJson() {
		if (packageJson.type === 'exists') {
			return packageJson.data;
		}

		if (packageJson.type === 'does-not-exist') {
			return null;
		}

		const pkgURL = new URL('./package.json', configURL);
		if (existsSync(pkgURL)) {
			packageJson = {
				type: 'exists',
				data: await fs.readFile(fileURLToPath(pkgURL)).then((res) => JSON.parse(res.toString())),
			};
			return packageJson.data;
		}

		packageJson = { type: 'does-not-exist' };
		return null;
	}

	switch (installResult) {
		case 'updated': {
			if (hasCloudflareIntegration) {
				const cloudflareConfigURL = new URL('./cloudflare.config.ts', configURL);
				if (!existsSync(cloudflareConfigURL)) {
					logger.info(
						'SKIP_FORMAT',
						`\n  ${magenta(`Astro will scaffold ${green('./cloudflare.config.ts')}.`)}\n`,
					);

					if (await askToContinue({ flags, logger })) {
						const data = await getPackageJson();
						const compatibilityDate = await getCloudflareCompatibilityDate(root);

						await fs.writeFile(
							cloudflareConfigURL,
							STUBS.CLOUDFLARE_CONFIG(data?.name ?? 'example', compatibilityDate),
							'utf-8',
						);
					}
				} else {
					logger.debug('add', 'Using existing Cloudflare configuration');
				}

				await updatePackageJsonScripts({
					configURL,
					flags,
					logger,
					scripts: { 'generate-types': 'cf workers types' },
				});
			}
			if (integrations.find((integration) => integration.id === 'tailwind')) {
				const dir = new URL('./styles/', new URL(userConfig.srcDir ?? './src/', root));
				const styles = new URL('./global.css', dir);
				if (!existsSync(styles)) {
					logger.info(
						'SKIP_FORMAT',
						`\n  ${magenta(`Astro will scaffold ${green('./src/styles/global.css')}.`)}\n`,
					);

					if (await askToContinue({ flags, logger })) {
						if (!existsSync(dir)) {
							await fs.mkdir(dir);
						}
						await fs.writeFile(styles, STUBS.TAILWIND_GLOBAL_CSS, 'utf-8');
					} else {
						logger.info(
							'SKIP_FORMAT',
							`\n  @tailwindcss/vite requires additional configuration. Please refer to https://docs.astro.build/en/guides/integrations-guide/tailwind/`,
						);
					}
				} else {
					logger.debug('add', `Using existing tailwind configuration`);
				}
			}
			if (integrations.find((integration) => integration.id === 'svelte')) {
				await setupIntegrationConfig({
					root,
					logger,
					flags,
					integrationName: 'Svelte',
					possibleConfigFiles: ['./svelte.config.js', './svelte.config.cjs', './svelte.config.mjs'],
					defaultConfigFile: './svelte.config.js',
					defaultConfigContent: STUBS.SVELTE_CONFIG,
				});
			}
			// Some lit dependencies needs to be hoisted, so for strict package managers like pnpm,
			// we add an .npmrc to hoist them
			if (
				integrations.find((integration) => integration.id === 'lit') &&
				(await detect({ cwd: fileURLToPath(root) }))?.name === 'pnpm'
			) {
				await setupIntegrationConfig({
					root,
					logger,
					flags,
					integrationName: 'Lit',
					possibleConfigFiles: ['./.npmrc'],
					defaultConfigFile: './.npmrc',
					defaultConfigContent: STUBS.LIT_NPMRC,
				});
			}
			break;
		}
		case 'cancelled': {
			logger.info(
				'SKIP_FORMAT',
				msg.cancelled(
					`Dependencies ${bold('NOT')} installed.`,
					`Be sure to install them manually before continuing!`,
				),
			);
			break;
		}
		case 'failure': {
			throw createPrettyError(new Error(`Unable to install dependencies`));
		}
		case 'none':
			break;
	}

	await addToGitignore(
		integrations.map((integration) => integration.packageName),
		{ root, flags, logger, commandExecutor },
	);

	let mod: ProxifiedModule<any> | undefined;
	try {
		mod = await loadFile(fileURLToPath(configURL));
		logger.debug('add', 'Parsed astro config');

		if (mod.exports.default.$type !== 'function-call') {
			// ensure config is wrapped with `defineConfig`
			mod.imports.$prepend({ imported: 'defineConfig', from: 'astro/config' });
			mod.exports.default = builders.functionCall('defineConfig', mod.exports.default);
		} else if (mod.exports.default.$args[0] == null) {
			// ensure first argument of `defineConfig` is not empty
			mod.exports.default.$args[0] = {};
		}
		logger.debug('add', 'Astro config ensured `defineConfig`');

		for (const integration of integrations) {
			if (isAdapter(integration)) {
				const officialExportName =
					OFFICIAL_ADAPTER_TO_IMPORT_MAP[integration.id as OfficialAdapterName] ??
					Object.values(OFFICIAL_ADAPTER_TO_IMPORT_MAP).find(
						(packageName) => packageName === integration.packageName,
					);
				if (officialExportName) {
					setAdapter(mod, integration, officialExportName);
				} else {
					logger.info(
						'SKIP_FORMAT',
						`\n  ${magenta(
							`Check our deployment docs for ${bold(
								integration.integrationName,
							)} to update your "adapter" config.`,
						)}`,
					);
				}
			} else if (integration.id === 'tailwind') {
				addVitePlugin(mod, 'tailwindcss', '@tailwindcss/vite');
			} else {
				addIntegration(mod, integration);
			}
			logger.debug('add', `Astro config added integration ${integration.id}`);
		}
	} catch (err) {
		logger.debug('add', 'Error parsing/modifying astro config: ', err);
		throw createPrettyError(err as Error);
	}

	let configResult: UpdateResult | undefined;

	if (mod) {
		try {
			configResult = await updateAstroConfig({
				configURL,
				mod,
				flags,
				logger,
				logAdapterInstructions: integrations.some(isAdapter),
			});
		} catch (err) {
			logger.debug('add', 'Error updating astro config', err);
			throw createPrettyError(err as Error);
		}
	}

	switch (configResult) {
		case 'cancelled': {
			logger.info(
				'SKIP_FORMAT',
				msg.cancelled(`Your configuration has ${bold('NOT')} been updated.`),
			);
			break;
		}
		case 'none': {
			const data = await getPackageJson();
			if (data) {
				const { dependencies = {}, devDependencies = {} } = data;
				const deps = Object.keys(Object.assign(dependencies, devDependencies));
				const missingDeps = integrations.filter(
					(integration) => !deps.includes(integration.packageName),
				);
				if (missingDeps.length === 0) {
					logger.info('SKIP_FORMAT', msg.success(`Configuration up-to-date.`));
					break;
				}
			}

			logger.info('SKIP_FORMAT', msg.success(`Configuration up-to-date.`));
			break;
		}
		// NOTE: failure shouldn't happen in practice because `updateAstroConfig` doesn't return that.
		// Pipe this to the same handling as `'updated'` for now.
		case 'failure':
		case 'updated':
		case undefined: {
			const list = integrations
				.map((integration) => `  - ${integration.integrationName}`)
				.join('\n');
			logger.info(
				'SKIP_FORMAT',
				msg.success(
					`Added the following integration${
						integrations.length === 1 ? '' : 's'
					} to your project:\n${list}`,
				),
			);
			if (integrations.find((integration) => integration.integrationName === 'tailwind')) {
				logger.warn(
					'SKIP_FORMAT',
					msg.actionRequired(
						'You must import your Tailwind stylesheet, e.g. in a shared layout:\n',
					),
				);
				clack.box(
					getDiffContent('---\n---', "---\nimport '../styles/global.css'\n---")!,
					'src/layouts/Layout.astro',
					{
						rounded: true,
						withGuide: false,
						width: 'auto',
					},
				);
			}
		}
	}

	const updateTSConfigResult = await updateTSConfig(cwd, logger, integrations, flags, {
		addIncludes: hasCloudflareIntegration ? ['./.cloudflare/types/index.d.ts'] : [],
	});

	switch (updateTSConfigResult) {
		case 'none': {
			break;
		}
		case 'cancelled': {
			logger.info(
				'SKIP_FORMAT',
				msg.cancelled(`Your TypeScript configuration has ${bold('NOT')} been updated.`),
			);
			break;
		}
		case 'failure': {
			throw new Error(
				`Unknown error parsing tsconfig.json or jsconfig.json. Could not update TypeScript settings.`,
			);
		}
		case 'updated':
			logger.info('SKIP_FORMAT', msg.success(`Successfully updated tsconfig`));
	}
}

function isAdapter(
	integration: IntegrationInfo,
): integration is IntegrationInfo & { type: 'adapter' } {
	return integration.type === 'adapter';
}

// Convert an arbitrary NPM package name into a JS identifier
// Some examples:
//  - @astrojs/image => image
//  - @astrojs/markdown-component => markdownComponent
//  - @astrojs/image@beta => image
//  - astro-cast => cast
//  - astro-cast@next => cast
//  - markdown-astro => markdown
//  - some-package => somePackage
//  - example.com => exampleCom
//  - under_score => underScore
//  - 123numeric => numeric
//  - @npm/thingy => npmThingy
//  - @npm/thingy@1.2.3 => npmThingy
//  - @jane/foo.js => janeFoo
//  - @tokencss/astro => tokencss
const toIdent = (name: string) => {
	const ident = name
		.trim()
		// Remove astro or (astrojs) prefix and suffix
		.replace(/[-_./]?astro(?:js)?[-_.]?/g, '')
		// drop .js suffix
		.replace(/\.js/, '')
		// convert to camel case
		.replace(/[.\-_/]+([a-zA-Z])/g, (_, w) => w.toUpperCase())
		// drop invalid first characters
		.replace(/^[^a-zA-Z$_]+/, '')
		// drop version or tag
		.replace(/@.*$/, '');
	return `${ident[0].toLowerCase()}${ident.slice(1)}`;
};

function createPrettyError(err: Error) {
	err.message = `Astro could not update your astro.config.js file safely.
Reason: ${err.message}

You will need to add these integration(s) manually.
Documentation: https://docs.astro.build/en/guides/integrations/`;
	return err;
}

function addIntegration(mod: ProxifiedModule<any>, integration: IntegrationInfo) {
	const config = getDefaultExportOptions(mod);
	const integrationId = toIdent(integration.id);

	if (!mod.imports.$items.some((imp) => imp.local === integrationId)) {
		mod.imports.$append({
			imported: 'default',
			local: integrationId,
			from: integration.packageName,
		});
	}

	config.integrations ??= [];
	if (
		!config.integrations.$ast.elements.some(
			(el: ASTNode) =>
				el.type === 'CallExpression' &&
				el.callee.type === 'Identifier' &&
				el.callee.name === integrationId,
		)
	) {
		config.integrations.push(builders.functionCall(integrationId));
	}
}

function addVitePlugin(mod: ProxifiedModule<any>, pluginId: string, packageName: string) {
	const config = getDefaultExportOptions(mod);

	if (!mod.imports.$items.some((imp) => imp.local === pluginId)) {
		mod.imports.$append({
			imported: 'default',
			local: pluginId,
			from: packageName,
		});
	}

	config.vite ??= {};
	config.vite.plugins ??= [];
	if (
		!config.vite.plugins.$ast.elements.some(
			(el: ASTNode) =>
				el.type === 'CallExpression' &&
				el.callee.type === 'Identifier' &&
				el.callee.name === pluginId,
		)
	) {
		config.vite.plugins.push(builders.functionCall(pluginId));
	}
}

function setAdapter(mod: ProxifiedModule<any>, adapter: IntegrationInfo, exportName: string) {
	const config = getDefaultExportOptions(mod);
	const adapterId = toIdent(adapter.id);

	if (!mod.imports.$items.some((imp) => imp.local === adapterId)) {
		mod.imports.$append({
			imported: 'default',
			local: adapterId,
			from: exportName,
		});
	}

	switch (exportName) {
		case '@astrojs/node':
			config.adapter = builders.functionCall(adapterId, { mode: 'standalone' });
			break;
		default:
			config.adapter = builders.functionCall(adapterId);
			break;
	}
}

type UpdateResult = 'none' | 'updated' | 'cancelled' | 'failure';

async function updateAstroConfig({
	configURL,
	mod,
	flags,
	logger,
	logAdapterInstructions,
}: {
	configURL: URL;
	mod: ProxifiedModule<any>;
	flags: Flags;
	logger: AstroLogger;
	logAdapterInstructions: boolean;
}): Promise<UpdateResult> {
	const input = await fs.readFile(fileURLToPath(configURL), { encoding: 'utf-8' });
	const output = generateCode(mod, {
		format: {
			objectCurlySpacing: true,
			useTabs: false,
			tabWidth: 2,
		},
	}).code;

	if (input === output) {
		return 'none';
	}

	const diff = getDiffContent(input, output);

	if (!diff) {
		return 'none';
	}

	logger.info(
		'SKIP_FORMAT',
		`\n  ${magenta('Astro will make the following changes to your config file:')}`,
	);

	clack.box(diff, configURL.pathname.split('/').pop(), {
		rounded: true,
		withGuide: false,
		width: 'auto',
	});

	if (logAdapterInstructions) {
		logger.info(
			'SKIP_FORMAT',
			magenta(
				`  For complete deployment options, visit\n  ${bold(
					'https://docs.astro.build/en/guides/deploy/',
				)}\n`,
			),
		);
	}

	if (await askToContinue({ flags, logger })) {
		await fs.writeFile(fileURLToPath(configURL), output, { encoding: 'utf-8' });
		logger.debug('add', `Updated astro config`);
		return 'updated';
	} else {
		return 'cancelled';
	}
}

async function updatePackageJsonScripts({
	configURL,
	flags,
	logger,
	scripts,
}: {
	configURL: URL;
	flags: Flags;
	logger: AstroLogger;
	scripts: Record<string, string>;
}): Promise<UpdateResult> {
	const pkgURL = new URL('./package.json', configURL);
	if (!existsSync(pkgURL)) {
		logger.debug('add', 'No package.json found, skipping scripts update');
		return 'none';
	}

	const pkgPath = fileURLToPath(pkgURL);
	const input = await fs.readFile(pkgPath, { encoding: 'utf-8' });
	const pkgJson = JSON.parse(input);

	pkgJson.scripts ??= {};
	let hasChanges = false;
	for (const [name, command] of Object.entries(scripts)) {
		if (!(name in pkgJson.scripts)) {
			pkgJson.scripts[name] = command;
			hasChanges = true;
		}
	}

	if (!hasChanges) {
		return 'none';
	}

	const output = JSON.stringify(pkgJson, null, 2);
	const diff = getDiffContent(input, output);

	if (!diff) {
		return 'none';
	}

	logger.info(
		'SKIP_FORMAT',
		`\n  ${magenta('Astro will add the following scripts to your package.json:')}`,
	);

	clack.box(diff, 'package.json', {
		rounded: true,
		withGuide: false,
		width: 'auto',
	});

	if (await askToContinue({ flags, logger })) {
		await fs.writeFile(pkgPath, output, { encoding: 'utf-8' });
		logger.debug('add', 'Updated package.json scripts');
		return 'updated';
	} else {
		return 'cancelled';
	}
}

/**
 * Returns the dependencies that `astro add` keeps as declared in `package.json` instead of
 * reinstalling them with a caret range.
 * A pin is kept when it satisfies the dependency's range, or when that range is only a hint.
 * When the integration itself (its first dependency) stays pinned below its hinted range, the
 * other ranges come from a release that will not be installed, so every dependency of that
 * integration already declared in `package.json` is kept, whether pinned or not.
 */
export function getPinnedDependencies(
	integrations: Pick<IntegrationInfo, 'dependencies'>[],
	packageJson: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> },
): Set<string> {
	const declared = { ...packageJson.devDependencies, ...packageJson.dependencies };
	const pinned = new Set<string>();
	const isPin = (version: string | undefined): version is string =>
		typeof version === 'string' && isValid(version);
	for (const { dependencies } of integrations) {
		const [integration, integrationRange, integrationHint] = dependencies[0];
		const integrationVersion = declared[integration];
		const keepsOlderIntegration =
			integrationHint === true &&
			isPin(integrationVersion) &&
			!satisfies(integrationVersion, integrationRange);
		for (const [name, range, hint] of dependencies) {
			const version = declared[name];
			if (typeof version !== 'string') continue;
			if (keepsOlderIntegration || (isPin(version) && (hint || satisfies(version, range)))) {
				pinned.add(name);
			}
		}
	}
	return pinned;
}

/**
 * Resolves the command that adds `specifiers` with `addArgs`. When `specifiers` is empty because
 * every dependency is pinned in `package.json`, resolves a plain install instead, which makes sure
 * the pinned packages are present in `node_modules`. Returns `null` if the agent has no such command.
 */
export function resolveInstallCommand(
	agent: Agent,
	addArgs: string[],
	specifiers: string[],
): { command: string; args: string[]; specifiers: string[] } | null {
	const command =
		specifiers.length === 0
			? resolveCommand(agent, 'install', [])
			: resolveCommand(agent, 'add', addArgs);
	if (!command) return null;
	return {
		...command,
		specifiers:
			command.command === 'deno'
				? specifiers.map((specifier) => `npm:${specifier}`) // Deno requires npm prefix to install packages
				: specifiers,
	};
}

async function convertIntegrationsToInstallSpecifiers(
	integrations: IntegrationInfo[],
	pinned: Set<string>,
): Promise<string[]> {
	const ranges: Record<string, string> = {};
	for (let { dependencies } of integrations) {
		for (const [name, range] of dependencies) {
			if (pinned.has(name)) continue;
			ranges[name] = range;
		}
	}
	return Promise.all(
		Object.entries(ranges).map(([name, range]) => resolveRangeToInstallSpecifier(name, range)),
	);
}

/**
 * Resolves package with a given range to a STABLE version
 * peerDependencies might specify a compatible prerelease,
 * but `astro add` should only ever install stable releases
 */
async function resolveRangeToInstallSpecifier(name: string, range: string): Promise<string> {
	const versions = await fetchPackageVersions(name);
	if (versions instanceof Error) return name;
	// Filter out any prerelease versions, but fallback if there are no stable versions
	const stableVersions = versions.filter((v) => !v.includes('-'));
	const maxStable = findMaxSatisfying(stableVersions, range) ?? findMaxSatisfying(versions, range);
	if (!maxStable) return name;
	return `${name}@^${maxStable}`;
}

// Allow forwarding of standard `npm install` flags
// See https://docs.npmjs.com/cli/v8/commands/npm-install#description
const INHERITED_FLAGS = new Set<string>([
	'P',
	'save-prod',
	'D',
	'save-dev',
	'E',
	'save-exact',
	'no-save',
]);

async function tryToInstallIntegrations({
	integrations,
	cwd,
	flags,
	logger,
}: {
	integrations: IntegrationInfo[];
	cwd?: string;
	flags: Flags;
	logger: AstroLogger;
}): Promise<UpdateResult> {
	const packageManager = await detect({
		cwd,
		// Include the `install-metadata` strategy to have the package manager that's
		// used for installation take precedence
		strategies: ['install-metadata', 'lockfile', 'packageManager-field', 'devEngines-field'],
	});
	logger.debug('add', `package manager: "${packageManager?.name}"`);
	if (!packageManager) return 'none';

	const inheritedFlags = Object.entries(flags)
		.map(([flag]) => {
			if (flag === '_') return;
			if (INHERITED_FLAGS.has(flag)) {
				if (flag.length === 1) return `-${flag}`;
				return `--${flag}`;
			}
		})
		.filter(Boolean)
		.flat() as string[];

	const packageJsonPath = path.join(resolveRoot(cwd), 'package.json');
	const pinned = existsSync(packageJsonPath)
		? getPinnedDependencies(integrations, JSON.parse(await fs.readFile(packageJsonPath, 'utf-8')))
		: new Set<string>();
	for (const name of pinned) {
		logger.info('add', `Keeping ${bold(name)} as declared in package.json.`);
	}
	const specifiers = await convertIntegrationsToInstallSpecifiers(integrations, pinned);

	const buildApproval: PnpmBuildApproval =
		packageManager.name === 'pnpm'
			? await getPnpmBuildApproval(
					integrations.map((integration) => integration.packageName),
					() => getPnpmVersion(cwd),
					runPnpmIn(cwd),
					specifiers.length === 0,
				)
			: { flags: [] };

	const installCommand = resolveInstallCommand(
		packageManager?.agent ?? 'npm',
		[...inheritedFlags, ...buildApproval.flags],
		specifiers,
	);
	if (!installCommand) return 'none';
	const installSpecifiers = installCommand.specifiers;

	const coloredOutput = `${bold(installCommand.command)} ${installCommand.args.join(' ')} ${cyan(installSpecifiers.join(' '))}`;
	logger.info(
		'SKIP_FORMAT',
		`\n  ${magenta('Astro will run the following command:')}\n  ${dim(
			'If you skip this step, you can always run it yourself later',
		)}`,
	);
	clack.box(coloredOutput, undefined, {
		rounded: true,
		withGuide: false,
		width: 'auto',
	});

	if (await askToContinue({ flags, logger })) {
		const spinner = clack.spinner({ withGuide: false });
		spinner.start('Installing dependencies...');
		try {
			if (buildApproval.approve) {
				try {
					await buildApproval.approve();
				} catch (err) {
					// Best effort: if this fails, `pnpm add` reports the unapproved build scripts itself.
					logger.debug('add', 'Error approving pnpm build scripts', err);
				}
			}
			await exec(installCommand.command, [...installCommand.args, ...installSpecifiers], {
				nodeOptions: {
					cwd,
					// reset NODE_ENV to ensure install command run in dev mode
					env: { NODE_ENV: undefined },
				},
			});
			spinner.stop('Dependencies installed.');
			return 'updated';
		} catch (err: any) {
			spinner.error('Error installing dependencies.');
			logger.debug('add', 'Error installing dependencies', err);
			// NOTE: `err.stdout` can be an empty string, so log the full error instead for a more helpful log
			logger.error(
				'add',
				`\n${[err.stdout, err.stderr].filter(Boolean).join('\n') || err.message}\n`,
			);
			return 'failure';
		}
	} else {
		return 'cancelled';
	}
}

async function validateIntegrations(
	integrations: string[],
	flags: Flags,
	logger: AstroLogger,
): Promise<IntegrationInfo[]> {
	// First, validate all package names to prevent command injection
	for (const integration of integrations) {
		assertValidPackageName(integration);
	}

	const spinner = clack.spinner({ withGuide: false });
	spinner.start('Resolving packages...');
	try {
		const integrationEntries = await Promise.all(
			integrations.map(async (integration): Promise<IntegrationInfo> => {
				const parsed = parseIntegrationName(integration);
				if (!parsed) {
					throw new Error(`${bold(integration)} does not appear to be a valid package name!`);
				}
				let { scope, name, tag, explicitTag } = parsed;
				let pkgJson;
				let pkgType: 'first-party' | 'third-party';

				if (scope && scope !== '@astrojs') {
					pkgType = 'third-party';
				} else {
					const firstPartyPkgCheck = await fetchPackageJson('@astrojs', name, tag);
					if (firstPartyPkgCheck instanceof Error) {
						if (firstPartyPkgCheck.message) {
							spinner.message(yellow(firstPartyPkgCheck.message));
						}
						spinner.message(yellow(`${bold(integration)} is not an official Astro package.`));
						if (!(await askToContinue({ flags, logger }))) {
							throw new Error(
								`No problem! Find our official integrations at ${cyan(
									'https://astro.build/integrations',
								)}`,
							);
						}
						spinner.message('Resolving with third party packages...');
						pkgType = 'third-party';
					} else {
						pkgType = 'first-party';
						pkgJson = firstPartyPkgCheck as any;
					}
				}
				if (pkgType === 'third-party') {
					const thirdPartyPkgCheck = await fetchPackageJson(scope, name, tag);
					if (thirdPartyPkgCheck instanceof Error) {
						if (thirdPartyPkgCheck.message) {
							spinner.message(yellow(thirdPartyPkgCheck.message));
						}
						throw new Error(`Unable to fetch ${bold(integration)}. Does the package exist?`);
					} else {
						pkgJson = thirdPartyPkgCheck as any;
					}
				}

				const resolvedScope = pkgType === 'first-party' ? '@astrojs' : scope;
				const packageName = `${resolvedScope ? `${resolvedScope}/` : ''}${name}`;
				let integrationName = packageName;
				let dependencies: IntegrationInfo['dependencies'] = [
					[pkgJson['name'], `^${pkgJson['version']}`, !explicitTag],
				];

				if (pkgJson['peerDependencies']) {
					const meta = pkgJson['peerDependenciesMeta'] || {};
					for (const peer in pkgJson['peerDependencies']) {
						const optional = meta[peer]?.optional || false;
						const isAstro = peer === 'astro';
						if (!optional && !isAstro) {
							dependencies.push([peer, pkgJson['peerDependencies'][peer]]);
						}
					}
				}

				if (packageName === '@astrojs/cloudflare') {
					const cfPackageJson = await fetchPackageJson(undefined, 'cf', 'latest');
					if (cfPackageJson instanceof Error) {
						throw new Error(`Unable to fetch ${bold('cf')}. Does the package exist?`);
					}
					dependencies.push([cfPackageJson['name'], `^${cfPackageJson['version']}`, true]);
				}

				let integrationType: IntegrationInfo['type'];
				const keywords = Array.isArray(pkgJson['keywords']) ? pkgJson['keywords'] : [];
				if (keywords.includes('astro-integration')) {
					integrationType = 'integration';
				} else if (keywords.includes('astro-adapter')) {
					integrationType = 'adapter';
				} else {
					throw new Error(
						`${bold(
							packageName,
						)} doesn't appear to be an integration or an adapter. Find our official integrations at ${cyan(
							'https://astro.build/integrations',
						)}`,
					);
				}

				if (integration === 'tailwind') {
					integrationName = 'tailwind';
					dependencies = [
						['@tailwindcss/vite', '^4.0.0'],
						['tailwindcss', '^4.0.0'],
					];
				}
				return {
					id: integration,
					packageName,
					dependencies,
					type: integrationType,
					integrationName,
				};
			}),
		);
		spinner.stop('Resolved packages.');
		return integrationEntries;
	} catch (e) {
		if (e instanceof Error) {
			spinner.error(e.message);
			process.exit(1);
		} else {
			throw e;
		}
	}
}

async function updateTSConfig(
	cwd = process.cwd(),
	logger: AstroLogger,
	integrationsInfo: IntegrationInfo[],
	flags: Flags,
	options?: { addIncludes?: string[] },
): Promise<UpdateResult> {
	const integrations = integrationsInfo.map(
		(integration) => integration.id as frameworkWithTSSettings,
	);
	const includesToAppend = Array.from(new Set((options?.addIncludes ?? []).filter(Boolean)));
	const firstIntegrationWithTSSettings = integrations.find((integration) =>
		presets.has(integration),
	);

	if (!firstIntegrationWithTSSettings && includesToAppend.length === 0) {
		return 'none';
	}

	let inputConfig = await loadTSConfig(cwd);
	let inputConfigText = '';

	if (inputConfig.error === 'invalid-config') {
		logger.warn(`add`, `Couldn't parse tsconfig.json or jsconfig.json: ${inputConfig.message}`);
		return 'failure';
	} else if (inputConfig.error === 'missing-config') {
		logger.debug('add', "Couldn't find tsconfig.json or jsconfig.json, generating one");
		const tsconfigFile = path.join(cwd, 'tsconfig.json');
		inputConfig = {
			tsconfig: defaultTSConfig,
			tsconfigFile: tsconfigFile,
			rawConfig: defaultTSConfig,
			sources: [tsconfigFile],
		};
	} else {
		inputConfigText = JSON.stringify(inputConfig.rawConfig, null, 2);
	}

	const configFileName = path.basename(inputConfig.tsconfigFile);

	let outputConfig = firstIntegrationWithTSSettings
		? updateTSConfigForFramework(inputConfig.rawConfig, firstIntegrationWithTSSettings)
		: { ...inputConfig.rawConfig };

	for (const include of includesToAppend) {
		const currentIncludes = Array.isArray(outputConfig.include) ? outputConfig.include : [];
		if (!currentIncludes.includes(include)) {
			outputConfig = { ...outputConfig, include: [...currentIncludes, include] };
		}
	}

	const output = JSON.stringify(outputConfig, null, 2);
	const diff = getDiffContent(inputConfigText, output);

	if (!diff) {
		return 'none';
	}

	logger.info(
		'SKIP_FORMAT',
		`\n  ${magenta(`Astro will make the following changes to your ${configFileName}:`)}`,
	);

	clack.box(diff, configFileName, {
		rounded: true,
		withGuide: false,
		width: 'auto',
	});

	if (firstIntegrationWithTSSettings) {
		// Every major framework, apart from Vue and Svelte requires different `jsxImportSource`, as such it's impossible to config
		// all of them in the same `tsconfig.json`. However, Vue only need `"jsx": "preserve"` for template intellisense which
		// can be compatible with some frameworks (ex: Solid)
		const conflictingIntegrations: string[] = Array.from(presets.keys()).filter(
			(config) => config !== 'vue',
		);
		const hasConflictingIntegrations =
			integrations.filter((integration) => presets.has(integration)).length > 1 &&
			integrations.filter((integration) => conflictingIntegrations.includes(integration)).length >
				0;

		if (hasConflictingIntegrations) {
			logger.info(
				'SKIP_FORMAT',
				red(
					`  ${bold(
						'Caution:',
					)} Selected UI frameworks require conflicting tsconfig.json settings, as such only settings for ${bold(
						firstIntegrationWithTSSettings,
					)} were used.\n  More information: https://docs.astro.build/en/guides/typescript/#errors-typing-multiple-jsx-frameworks-at-the-same-time\n`,
				),
			);
		}
	}

	if (await askToContinue({ flags, logger })) {
		await fs.writeFile(inputConfig.tsconfigFile, output, {
			encoding: 'utf-8',
		});
		logger.debug('add', `Updated ${configFileName} file`);
		return 'updated';
	} else {
		return 'cancelled';
	}
}

export function parseIntegrationName(spec: string) {
	const result = parseNpmName(spec);
	if (!result) return;
	let { scope, name } = result;
	let tag = 'latest';
	let explicitTag = false;
	if (scope) {
		name = name.replace(scope + '/', '');
	}
	if (name.includes('@')) {
		const tagged = name.split('@');
		name = tagged[0];
		tag = tagged[1];
		explicitTag = true;
	}
	return { scope, name, tag, explicitTag };
}

let hasHintedAboutYesFlag = false;

async function askToContinue({
	flags,
	logger,
}: {
	flags: Flags;
	logger: AstroLogger;
}): Promise<boolean> {
	if (flags.yes || flags.y) return true;
	if (!hasHintedAboutYesFlag) {
		hasHintedAboutYesFlag = true;
		logger.info('SKIP_FORMAT', dim('  To run this command without prompts, pass the --yes flag\n'));
	}
	const response = await clack.confirm({
		message: colors.bold('Continue?'),
		initialValue: true,
		withGuide: false,
	});

	return response === true;
}

function getDiffContent(input: string, output: string): string | null {
	let changes = [];
	for (const change of diffWords(input, output)) {
		let lines = change.value.trim().split('\n').slice(0, change.count);
		if (lines.length === 0) continue;
		if (change.added) {
			if (!change.value.trim()) continue;
			changes.push(change.value);
		}
	}
	if (changes.length === 0) {
		return null;
	}

	let diffed = output;
	for (let newContent of changes) {
		const coloredOutput = newContent
			.split('\n')
			.map((ln) => (ln ? green(ln) : ''))
			.join('\n');
		diffed = diffed.replace(newContent, coloredOutput);
	}

	return diffed;
}

async function setupIntegrationConfig(opts: {
	root: URL;
	logger: AstroLogger;
	flags: Flags;
	integrationName: string;
	possibleConfigFiles: string[];
	defaultConfigFile: string;
	defaultConfigContent: string;
}) {
	const logger = opts.logger;
	const possibleConfigFiles = opts.possibleConfigFiles.map((p) =>
		fileURLToPath(new URL(p, opts.root)),
	);
	let alreadyConfigured = false;
	for (const possibleConfigPath of possibleConfigFiles) {
		if (existsSync(possibleConfigPath)) {
			alreadyConfigured = true;
			break;
		}
	}
	if (!alreadyConfigured) {
		logger.info(
			'SKIP_FORMAT',
			`\n  ${magenta(`Astro will generate a minimal ${bold(opts.defaultConfigFile)} file.`)}\n`,
		);
		if (await askToContinue({ flags: opts.flags, logger })) {
			await fs.writeFile(
				fileURLToPath(new URL(opts.defaultConfigFile, opts.root)),
				opts.defaultConfigContent,
				{
					encoding: 'utf-8',
				},
			);
			logger.debug('add', `Generated default ${opts.defaultConfigFile} file`);
		}
	} else {
		logger.debug('add', `Using existing ${opts.integrationName} configuration`);
	}
}

type GitignoreEntry = { type: 'file' | 'folder'; pattern: string };

const adapterGitignoreEntries = new Map<string, GitignoreEntry[]>([
	[
		OFFICIAL_ADAPTER_TO_IMPORT_MAP.cloudflare,
		[
			{ type: 'folder', pattern: '.wrangler/' },
			{ type: 'file', pattern: 'worker-configuration.d.ts' },
		],
	],
	// The Vercel adapter outputs to .vercel/output which should be gitignored
	[OFFICIAL_ADAPTER_TO_IMPORT_MAP.vercel, [{ type: 'folder', pattern: '.vercel' }]],
	[OFFICIAL_ADAPTER_TO_IMPORT_MAP.netlify, [{ type: 'folder', pattern: '.netlify/' }]],
]);

function hasAdapterRule(content: string, prefix: string, entry: GitignoreEntry) {
	const name = path.posix.basename(entry.pattern);
	const target = path.posix.join(prefix, name);
	return content.split(/\r?\n/).some((line) => {
		if (!line || line.startsWith('#')) return false;
		const pattern = line.replace(/^!/, '').replace(/(?<!\\) +$/, '');
		if (pattern.endsWith('/') && entry.type === 'file') return false;
		const segments = pattern.replace(/^\//, '').replace(/\/$/, '').split('/');
		const index = segments.findIndex((segment) => segment.replace(/\\(.)/g, '$1') === name);
		if (index < 0 || (entry.type === 'file' && index !== segments.length - 1)) return false;
		if (!pattern.startsWith('/') && segments.length === 1) return true;
		const adapterPattern = [...segments.slice(0, index), name].join('/');
		return picomatch.isMatch(target, adapterPattern, {
			dot: true,
			nobrace: true,
			noext: true,
			nonegate: true,
		});
	});
}

export async function addToGitignore(
	packageNames: string[],
	{ root, flags, logger, commandExecutor }: AddOptions & { root: URL; logger: AstroLogger },
) {
	const entries = [...new Set(packageNames)].flatMap(
		(name) => adapterGitignoreEntries.get(name) ?? [],
	);
	if (entries.length === 0) return;
	const gitignorePath = new URL('./.gitignore', root);
	const exists = existsSync(gitignorePath);
	const content = exists ? await fs.readFile(gitignorePath, 'utf8') : '';
	const rootPath = path.resolve(fileURLToPath(root));
	let repoPrefix: string | undefined;
	try {
		const { stdout } = await commandExecutor.execute('git', ['rev-parse', '--show-prefix'], {
			cwd: rootPath,
		});
		repoPrefix = stdout.replace(/\r?\n$/, '');
	} catch (error) {
		logger.debug('add', 'Using local .gitignore rules because Git is unavailable', error);
	}

	const rules = [{ prefix: '', content }];
	const projectDirs = repoPrefix?.split('/').filter(Boolean) ?? [];
	let directory = rootPath;
	let prefix = '';
	for (const segment of projectDirs.reverse()) {
		directory = path.dirname(directory);
		prefix = path.posix.join(segment, prefix);
		const ignoreFile = path.join(directory, '.gitignore');
		if (existsSync(ignoreFile)) {
			rules.push({ prefix, content: await fs.readFile(ignoreFile, 'utf8') });
		}
	}
	const entriesToAdd: string[] = [];
	for (const entry of entries) {
		if (rules.some((rule) => hasAdapterRule(rule.content, rule.prefix, entry))) continue;
		if (entry.type === 'folder' && existsSync(path.join(rootPath, entry.pattern, '.gitignore'))) {
			continue;
		}
		if (repoPrefix !== undefined) {
			try {
				const target = entry.type === 'folder' ? appendForwardSlash(entry.pattern) : entry.pattern;
				const { stdout } = await commandExecutor.execute(
					'git',
					['check-ignore', '-v', '-z', '--no-index', '--stdin'],
					{ cwd: rootPath, input: `${target}\0` },
				);
				const [source] = stdout.split('\0', 1);
				if (source && !path.isAbsolute(source) && path.basename(source) === '.gitignore') continue;
			} catch (error) {
				if (!(error instanceof CommandExecutionError && error.exitCode === 1)) {
					logger.debug('add', `Could not check Git ignore rules for ${entry.pattern}`, error);
				}
			}
		}
		entriesToAdd.push(entry.pattern);
	}

	if (entriesToAdd.length === 0) {
		logger.debug('add', 'Using existing .gitignore rules');
		return;
	}

	const gitignoreLabel = new Intl.ListFormat('en', {
		style: 'long',
		type: 'conjunction',
	}).format(entriesToAdd);

	const message = exists
		? `Astro will add ${green(gitignoreLabel)} to ${green('.gitignore')}.`
		: `Astro will create ${green('.gitignore')} with ${green(gitignoreLabel)}.`;
	logger.info('SKIP_FORMAT', `\n  ${magenta(message)}\n`);

	if (await askToContinue({ flags, logger })) {
		const separator = content === '' ? '' : content.endsWith('\n') ? '\n' : '\n\n';
		await fs.appendFile(gitignorePath, `${separator}${entriesToAdd.join('\n')}\n`, 'utf8');
		logger.debug('add', `Updated .gitignore with ${gitignoreLabel}`);
	}
}
