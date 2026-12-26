import { exec } from '../exec.js';

// Packages that integrations install (directly or transitively) whose build scripts must run.
const BUILD_DEPENDENCIES: Record<string, string[]> = {
	'@astrojs/cloudflare': ['workerd'],
};

/** Runs `pnpm` with the given arguments and resolves with its stdout. */
export type RunPnpm = (args: string[]) => Promise<string>;

export interface PnpmBuildApproval {
	/** Flags to pass to `pnpm add`. */
	flags: string[];
	/** Persists the approvals to the pnpm config. Must run before `pnpm add`, after the user confirms. */
	approve?: () => Promise<void>;
}

/**
 * Returns how to approve the build scripts of dependencies installed by the given integrations
 * when running `pnpm add`. `getVersion` is only called when such dependencies exist.
 *
 * Packages that the project already allows or denies in `allowBuilds` are left out.
 *
 * pnpm v11+ enables `strictDepBuilds` by default, which makes `pnpm add` exit with
 * `ERR_PNPM_IGNORED_BUILDS` when a new dependency has an unapproved build script.
 *
 * - pnpm v11.23+: pass `--allow-build=<pkg>`, which pnpm merges into the existing `allowBuilds`.
 * - pnpm v11.0–v11.22: `--allow-build` replaces the existing `allowBuilds` map rather than merging
 *   into it, so the packages are merged into the existing map via `pnpm config set` instead.
 * - Older or unknown versions: nothing. They don't fail on unapproved builds and may not support
 *   the flag (pnpm v9 rejects it as an unknown option).
 *
 * @see https://pnpm.io/settings/build#strictdepbuilds
 * @see https://pnpm.io/settings/build#allowbuilds
 * @see https://pnpm.io/cli/add#--allow-build
 * @see https://github.com/pnpm/pnpm/issues/13872 (`--allow-build` merges since v11.23.0)
 */
export async function getPnpmBuildApproval(
	integrationPackageNames: string[],
	getVersion: () => Promise<string | undefined>,
	runPnpm: RunPnpm,
): Promise<PnpmBuildApproval> {
	const packages = [
		...new Set(integrationPackageNames.flatMap((name) => BUILD_DEPENDENCIES[name] ?? [])),
	];
	if (packages.length === 0) return { flags: [] };
	const [major, minor] = ((await getVersion()) ?? '').split('.').map((n) => Number.parseInt(n, 10));
	if (!(major >= 11)) return { flags: [] };
	if (major > 11 || minor >= 23) {
		// Passing the flag is safe when the setting can't be read: for a denied package, pnpm exits with
		// `ERR_PNPM_OVERRIDING_IGNORED_BUILT_DEPENDENCIES` instead of changing the project's choice.
		const { allowBuilds } = await readAllowBuilds(runPnpm).catch(() => ({ allowBuilds: {} }));
		return {
			flags: filterUndecided(packages, allowBuilds).map((name) => `--allow-build=${name}`),
		};
	}
	return { flags: [], approve: () => mergeAllowBuildsConfig(packages, runPnpm) };
}

/**
 * Reads the `allowBuilds` setting of the pnpm workspace, which is empty when the project doesn't
 * set it. Also returns the `scope` flags that make `pnpm config` target the same file.
 * Throws if pnpm fails or its output can't be parsed.
 */
async function readAllowBuilds(
	runPnpm: RunPnpm,
): Promise<{ scope: string[]; allowBuilds: Record<string, unknown> }> {
	// `allowBuilds` lives in the workspace root's `pnpm-workspace.yaml`. `--workspace-root` targets
	// it from nested packages, but errors outside a workspace. In that case, pnpm creates
	// `pnpm-workspace.yaml` in the current directory.
	// - `pnpm config get/set`: https://pnpm.io/cli/config
	// - `--workspace-root`: https://pnpm.io/pnpm-cli#-w---workspace-root
	let scope: string[] = ['--workspace-root'];
	let output: string;
	try {
		output = await runPnpm([...scope, 'config', 'get', 'allowBuilds', '--json']);
	} catch {
		scope = [];
		output = await runPnpm(['config', 'get', 'allowBuilds', '--json']);
	}
	// For an unset value, pnpm prints `undefined` or nothing at all, depending on the version.
	if (['', 'undefined'].includes(output.trim())) return { scope, allowBuilds: {} };
	const value = JSON.parse(output);
	const isMap = value && typeof value === 'object' && !Array.isArray(value);
	return { scope, allowBuilds: isMap ? value : {} };
}

/** Returns the `packages` that `allowBuilds` neither allows nor denies. */
function filterUndecided(packages: string[], allowBuilds: Record<string, unknown>): string[] {
	// Some pnpm versions add ignored builds as `<pkg>: set this to true or false`, so an entry only
	// counts as a choice when it's a boolean.
	return packages.filter((name) => typeof allowBuilds[name] !== 'boolean');
}

/** Allows undecided `packages` in the `allowBuilds` setting, keeping existing entries. */
async function mergeAllowBuildsConfig(packages: string[], runPnpm: RunPnpm): Promise<void> {
	const { scope, allowBuilds } = await readAllowBuilds(runPnpm);
	const undecided = filterUndecided(packages, allowBuilds);
	if (undecided.length === 0) return;
	const approved = Object.fromEntries(undecided.map((name) => [name, true]));
	await runPnpm([
		...scope,
		'config',
		'set',
		'--location',
		'project',
		'allowBuilds',
		JSON.stringify({ ...allowBuilds, ...approved }),
		'--json',
	]);
}

/** Returns the version of the `pnpm` binary run in `cwd`, or `undefined` if it can't be determined. */
export async function getPnpmVersion(cwd: string | undefined): Promise<string | undefined> {
	try {
		return (await runPnpmIn(cwd)(['--version'])).trim();
	} catch {
		return undefined;
	}
}

export function runPnpmIn(cwd: string | undefined): RunPnpm {
	return async (args) => {
		const { stdout } = await exec('pnpm', args, { nodeOptions: { cwd } });
		return stdout;
	};
}
