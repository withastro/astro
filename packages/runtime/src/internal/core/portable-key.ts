/**
 * Resolves a specifier that carries a build-machine absolute path prefix to the manifest key it
 * refers to.
 *
 * Integration releases published before the portable manifest key format embed absolute
 * component paths, while the manifest stores keys relative to the project root, so an exact
 * lookup misses. This trims leading path segments from the specifier until a key matches.
 *
 * TODO(v8): remove this compatibility helper once integrations that emit `moduleId` and island
 * component paths all emit root-relative paths. See withastro/astro#18323.
 */
export function resolvePortableKey(
	has: (key: string) => boolean,
	specifier: string,
): string | undefined {
	const normalized = specifier.replaceAll('\\', '/');
	// Strip a Windows drive prefix such as `C:` so the walk starts at the path root.
	const start = /^[A-Za-z]:/.test(normalized) ? 2 : 0;
	if (normalized[start] !== '/') {
		return undefined;
	}
	let candidate = normalized.slice(start);
	while (candidate.length > 1) {
		const slash = candidate.indexOf('/', 1);
		if (slash === -1) {
			return undefined;
		}
		candidate = candidate.slice(slash);
		if (has(candidate)) {
			return candidate;
		}
	}
	return undefined;
}
