import type { AstroConfig, AstroIntegrationLogger } from 'astro';

const MAX_ALLOWED_ORIGINS = 10;
const ANY_ORIGIN = '*';

/** A hostname without a protocol, port, path, or wildcard */
const HOSTNAME_RE = /^[\w-]+(?:\.[\w-]+)*$/;

/** A leading `*.`, matching one subdomain level, or `**.`, matching any number */
const WILDCARD_PREFIX_RE = /^\*\*?\./;

const URL_TRANSFORMATIONS_HINT =
	'Set `images.urlTransformations` in your `cloudflare.config.ts` to configure URL transformations yourself.';

type RemotePattern = AstroConfig['image']['remotePatterns'][number];
type Skip = { skip: string };

/** Settings for Cloudflare's `/cdn-cgi/image/` URL transformations */
export interface UrlTransformations {
	allowedOrigins?: string[];
}

/**
 * Converts the origins Astro generates `/cdn-cgi/image/` URLs for to Cloudflare's URL
 * transformations settings: remote images allowed by `image.domains` and `image.remotePatterns`,
 * and imported images served from `build.assetsPrefix`.
 *
 * Origins can't express a protocol or port, and their wildcards and paths are prefixes, so the
 * result can be looser than Astro's patterns. Astro still checks each remote image against its
 * patterns before generating a transformation URL for it. A pattern without a hostname allows any
 * origin, as it does for Astro's own image endpoint.
 *
 * @param config - Astro's config.
 * @param logger - Warns about each entry that is ignored, or that allows any origin.
 * @param options.dev - Whether the settings are for local development, where Miniflare can fetch
 *   images from hosts Cloudflare can't, such as `localhost`.
 * @returns The settings, without `allowedOrigins` when no remote images are allowed, which leaves
 *   transformations restricted to the Worker's own zone.
 * @throws If the result has more origins than Cloudflare allows.
 */
export function getUrlTransformations(
	config: Pick<AstroConfig, 'image' | 'build'>,
	logger: AstroIntegrationLogger,
	{ dev = false }: { dev?: boolean } = {},
): UrlTransformations {
	const origins: string[] = [];
	let anyOrigin = false;

	for (const domain of new Set(config.image.domains)) {
		const result = toHostname(domain, 'Astro only matches it as an exact hostname', dev);
		if (typeof result === 'string') {
			origins.push(result);
		} else {
			logger.warn(
				`Ignoring the \`image.domains\` entry "${domain}" for URL transformations: ${result.skip}`,
			);
		}
	}
	const patterns = new Map(config.image.remotePatterns.map((p) => [JSON.stringify(p), p]));
	for (const pattern of patterns.values()) {
		const result = toAllowedOrigin(pattern, dev);
		if (result === ANY_ORIGIN) {
			anyOrigin = true;
		} else if (typeof result === 'string') {
			origins.push(result);
		} else {
			logger.warn(
				`Ignoring the \`image.remotePatterns\` entry for "${pattern.hostname ?? pattern.protocol}" for URL transformations: ${result.skip}`,
			);
		}
	}
	for (const prefix of getAssetsPrefixHostnames(config.build.assetsPrefix)) {
		const result = toHostname(prefix, 'it is not a hostname', dev);
		if (typeof result === 'string') {
			origins.push(result);
		} else {
			logger.warn(
				`Ignoring the \`build.assetsPrefix\` "${prefix}" for URL transformations: ${result.skip}`,
			);
		}
	}

	if (anyOrigin) {
		logger.warn(
			`URL transformations allow images from any origin, because an \`image.remotePatterns\` entry has no \`hostname\`. Anyone can use this Worker's \`/cdn-cgi/image/\` URLs to transform remote images. ${URL_TRANSFORMATIONS_HINT}`,
		);
		return { allowedOrigins: [ANY_ORIGIN] };
	}

	const allowedOrigins = removeCovered(origins);
	if (allowedOrigins.length === 0) {
		return {};
	}
	if (allowedOrigins.length > MAX_ALLOWED_ORIGINS) {
		throw new Error(
			`\`image.domains\`, \`image.remotePatterns\`, and \`build.assetsPrefix\` allow ${allowedOrigins.length} origins for URL transformations, but Cloudflare allows at most ${MAX_ALLOWED_ORIGINS}. ${URL_TRANSFORMATIONS_HINT}`,
		);
	}
	return { allowedOrigins };
}

function toAllowedOrigin(pattern: RemotePattern, dev: boolean): string | Skip {
	const protocol = pattern.protocol?.toLowerCase();
	if (protocol && protocol !== 'http' && protocol !== 'https') {
		return { skip: 'it allows no HTTP origins.' };
	}
	if (pattern.pathname && !pattern.pathname.startsWith('/')) {
		return { skip: 'its `pathname` must start with "/".' };
	}
	if (!pattern.hostname) {
		return ANY_ORIGIN;
	}

	// Cloudflare's `*.` matches any number of subdomain levels and the domain itself
	const wildcard = WILDCARD_PREFIX_RE.test(pattern.hostname);
	const hostname = toHostname(
		pattern.hostname.replace(WILDCARD_PREFIX_RE, ''),
		'Astro only supports a leading `*.` or `**.` wildcard, so it never matches',
		dev,
	);
	if (typeof hostname !== 'string') {
		return hostname;
	}

	// Cloudflare's paths are prefixes without wildcards, so Astro's trailing `/*` and `/**`, and
	// anything else Cloudflare can't express, are cut to the prefix before them
	let pathname = pattern.pathname ?? '';
	const unsupported = pathname.search(/[*,%?#]/);
	if (unsupported !== -1) {
		pathname = pathname.slice(0, unsupported);
	}

	const origin = wildcard ? `*.${hostname}` : hostname;
	return pathname === '/' ? origin : `${origin}${pathname}`;
}

function toHostname(value: string, invalidReason: string, dev: boolean): string | Skip {
	if (!HOSTNAME_RE.test(value)) {
		return { skip: `${invalidReason}.` };
	}
	if (!dev && !value.includes('.')) {
		return {
			skip: "Cloudflare's allowed origins need at least two labels, such as `example.com`.",
		};
	}
	return value;
}

function getAssetsPrefixHostnames(assetsPrefix: AstroConfig['build']['assetsPrefix']): string[] {
	const prefixes =
		typeof assetsPrefix === 'string' ? [assetsPrefix] : Object.values(assetsPrefix ?? {});
	return prefixes.flatMap((prefix) => {
		const url = URL.parse(prefix);
		return url?.protocol === 'http:' || url?.protocol === 'https:' ? [url.hostname] : [];
	});
}

/** Removes duplicates and origins that another origin already allows */
function removeCovered(origins: string[]): string[] {
	const unique = [...new Set(origins)];
	return unique.filter(
		(origin) => !unique.some((other) => other !== origin && covers(other, origin)),
	);
}

function covers(outer: string, inner: string): boolean {
	const [outerHost, outerPath] = splitOrigin(outer);
	const [innerHost, innerPath] = splitOrigin(inner);
	const hostCovered =
		outerHost === innerHost ||
		(outerHost.startsWith('*.') &&
			(innerHost === outerHost.slice(2) || innerHost.endsWith(outerHost.slice(1))));
	return hostCovered && innerPath.startsWith(outerPath);
}

function splitOrigin(origin: string): [string, string] {
	const slash = origin.indexOf('/');
	return slash === -1 ? [origin, ''] : [origin.slice(0, slash), origin.slice(slash)];
}
