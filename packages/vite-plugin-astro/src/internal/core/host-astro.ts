import fs from 'node:fs';
import { createRequire } from 'node:module';

/**
 * Returns whether the `astro` package installed in the project keys its build manifest by paths
 * relative to the project root, which compiled components must then emit in builds.
 *
 * Astro 7.5.0 introduced root-relative manifest keys; Astro 7.4.x keys the manifest by absolute
 * paths but accepts this package through a `^0.1.x` range, so the ids must match the installed
 * version. See https://github.com/withastro/astro/issues/19028.
 *
 * Returns `true` when `astro` cannot be resolved from `root` or its version cannot be read.
 */
export function hostAstroUsesRootRelativeIds(root: URL): boolean {
	let version: string;
	try {
		const require = createRequire(new URL('package.json', root));
		version = JSON.parse(fs.readFileSync(require.resolve('astro/package.json'), 'utf-8')).version;
	} catch {
		return true;
	}
	const match = /^(\d+)\.(\d+)\./.exec(version ?? '');
	if (!match) return true;
	const major = Number(match[1]);
	const minor = Number(match[2]);
	return major > 7 || (major === 7 && minor >= 5);
}
