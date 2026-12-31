import { posix } from 'node:path';
import type {
	AstroConfig,
	HookParameters,
	IntegrationResolvedRoute,
	ValidRedirectStatus,
} from 'astro';
import { type HostRouteDefinition, HostRoutes } from './host-route.js';

const pathJoin = posix.join;

function getRedirectStatus(route: IntegrationResolvedRoute): ValidRedirectStatus {
	if (typeof route.redirect === 'object') {
		return route.redirect.status;
	}
	return 301;
}

interface CreateRedirectsFromAstroRoutesParams {
	config: Pick<AstroConfig, 'build' | 'output' | 'base' | 'trailingSlash'>;
	/**
	 * Maps a `RouteData` to a dynamic target
	 */
	routeToDynamicTargetMap: Map<IntegrationResolvedRoute, string>;
	dir: URL;
	buildOutput: 'static' | 'server';
	assets: HookParameters<'astro:build:done'>['assets'];
}

/**
 * Returns the path(s) to use for a redirect entry based on the trailingSlash config.
 * - 'always': ensures the path ends with '/'
 * - 'never': ensures the path does not end with '/'
 * - 'ignore'(default): returns both with and without trailing slash variants
 */
export function getTrailingSlashPaths(
	inputPath: string,
	trailingSlash: 'always' | 'never' | 'ignore',
): string[] {
	if (inputPath === '/') {
		return ['/'];
	}

	const hasTrailingSlash = inputPath.endsWith('/');
	const withoutSlash = hasTrailingSlash ? inputPath.slice(0, -1) : inputPath;
	const withSlash = hasTrailingSlash ? inputPath : inputPath + '/';

	switch (trailingSlash) {
		case 'always':
			return [withSlash];
		case 'never':
			return [withoutSlash];
		case 'ignore':
		default:
			return [withoutSlash, withSlash];
	}
}

/**
 * Takes a set of routes and creates a Redirects object from them.
 */
export function createRedirectsFromAstroRoutes({
	config,
	routeToDynamicTargetMap,
	dir,
	buildOutput,
	assets,
}: CreateRedirectsFromAstroRoutesParams): HostRoutes {
	const base =
		config.base && config.base !== '/'
			? config.base.endsWith('/')
				? config.base.slice(0, -1)
				: config.base
			: '';
	const redirects = new HostRoutes();

	for (const [route, dynamicTarget = ''] of routeToDynamicTargetMap) {
		const distURL = assets?.get(route.pattern);
		// A route with a `pathname` is as static route.
		if (route.pathname) {
			if (route.redirect) {
				// A redirect route without dynamic parts. Get the redirect status
				// from the user if provided.
				// For redirect routes, `entrypoint` preserves the original source path
				// (including trailing slash) while `pathname` normalizes it away.
				// Use `entrypoint` when available to keep trailing slashes in _redirects.
				const inputPath =
					route.type === 'redirect' && route.entrypoint ? route.entrypoint : route.pathname;

				// Generate redirect entries based on trailingSlash config.
				const trailingSlash = config.trailingSlash ?? 'ignore';
				const paths = getTrailingSlashPaths(inputPath, trailingSlash);
				for (const path of paths) {
					redirects.add({
						dynamic: false,
						input: `${base}${path}`,
						target:
							typeof route.redirect === 'object' ? route.redirect.destination : route.redirect,
						status: getRedirectStatus(route),
						weight: 2,
					});
				}
				continue;
			}

			// If this is a static build we don't want to add redirects to the HTML file.
			if (buildOutput === 'static') {
				continue;
			}

			if (distURL) {
				redirects.add({
					dynamic: false,
					input: `${base}${route.pathname}`,
					target: prependForwardSlash(distURL.toString().replace(dir.toString(), '')),
					status: 200,
					weight: 2,
				});
			} else {
				redirects.add({
					dynamic: false,
					input: `${base}${route.pathname}`,
					target: dynamicTarget,
					status: 200,
					weight: 2,
				});

				if (route.pattern === '/404') {
					redirects.add({
						dynamic: true,
						input: '/*',
						target: dynamicTarget,
						status: 404,
						weight: 0,
					});
				}
			}
		} else {
			// This is the dynamic route code. This generates a pattern from a dynamic
			// route formatted with *s in place of the Astro dynamic/spread syntax.
			const pattern = generateDynamicPattern(route);

			if (distURL) {
				const targetRoute = route.redirectRoute ?? route;
				let target: string;
				if (route.type === 'redirect' && !route.redirectRoute) {
					// No `redirectRoute`: an external URL, or a path with no route. Like Astro, never fill a host.
					const destination =
						typeof route.redirect === 'object' ? route.redirect.destination : route.redirect!;
					let pathStart = 0;
					if (/^(?:https?:)?\/\//.test(destination)) {
						const authorityStart = destination.indexOf('//') + 2;
						const authorityLength = destination.slice(authorityStart).search(/[/?#]/);
						pathStart =
							authorityLength === -1 ? destination.length : authorityStart + authorityLength;
					}
					target = destination.slice(pathStart);
					for (const part of route.segments.flat()) {
						if (part.dynamic) {
							target = target.replaceAll(`[${part.content}]`, () =>
								part.spread ? ':splat' : `:${part.content}`,
							);
						}
					}
					target = destination.slice(0, pathStart) + target;
				} else if (route.type === 'redirect') {
					// A redirect sends the browser to the destination page. In a target, hosts only
					// substitute a splat written as `:splat`; a `*` there is kept literally.
					target = generateDynamicPattern(targetRoute, ':splat');
				} else {
					// This route was prerendered and should be forwarded to the HTML file.
					target = generateDynamicPattern(targetRoute);
					if (config.build.format === 'directory') {
						target = pathJoin(target, 'index.html');
					} else {
						target += '.html';
					}
				}
				redirects.add({
					dynamic: true,
					input: `${base}${pattern}`,
					target,
					status: route.type === 'redirect' ? getRedirectStatus(route) : 200,
					weight: 1,
				});
			} else {
				redirects.add({
					dynamic: true,
					input: `${base}${pattern}`,
					target: dynamicTarget,
					status: 200,
					weight: 1,
				});
			}
		}
	}

	return redirects;
}

/**
 * Converts an Astro dynamic route into one formatted like:
 * /team/articles/*
 * With stars replacing spread and :id syntax replacing [id]
 */
function generateDynamicPattern(route: IntegrationResolvedRoute, spread = '*') {
	return (
		'/' +
		route.segments
			.map(([part]) => {
				//(part.dynamic ? '*' : part.content)
				if (part.dynamic) {
					if (part.spread) {
						return spread;
					} else {
						return ':' + part.content;
					}
				} else {
					return part.content;
				}
			})
			.join('/')
	);
}

function prependForwardSlash(str: string) {
	return str.startsWith('/') ? str : '/' + str;
}

/**
 * Creates a hosted route definition from an `IntegrationResolveRoute`
 * @param route
 * @param config
 */
export function createHostedRouteDefinition(
	route: IntegrationResolvedRoute,
	config: AstroConfig,
): HostRouteDefinition {
	const base =
		config.base && config.base !== '/'
			? config.base.endsWith('/')
				? config.base.slice(0, -1)
				: config.base
			: '';

	if (route.pattern === '/404') {
		return {
			dynamic: true,
			input: '/*',
			status: 404,
		};
	}

	if (route.pathname) {
		return {
			input: `${base}${route.pathname}`,
			status: 200,
			dynamic: false,
		};
	} else {
		// This is the dynamic route code. This generates a pattern from a dynamic
		// route formatted with *s in place of the Astro dynamic/spread syntax.
		const pattern = generateDynamicPattern(route);
		return {
			dynamic: true,
			input: `${base}${pattern}`,
			status: 200,
		};
	}
}
