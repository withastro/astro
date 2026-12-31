import type { Params } from '../../types/public/common.js';
import type { RedirectConfig } from '../../types/public/index.js';
import type { RouteData } from '../../types/public/internal.js';
import { markFeatureUsed, FetchFeatures } from '../fetch/features.js';
import type { FetchState } from '../fetch/fetch-state.js';
import { getRouteGenerator } from '../routing/generator.js';
import { rejectInvalidEncoding } from '../routing/invalid-encoding.js';

function isExternalURL(url: string): boolean {
	return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('//');
}

export function redirectIsExternal(redirect: RedirectConfig): boolean {
	if (typeof redirect === 'string') {
		return isExternalURL(redirect);
	} else {
		return isExternalURL(redirect.destination);
	}
}

/**
 * Computes the HTTP status code for a redirect response.
 *
 * - If the route has a `redirectRoute` and an explicit numeric status, that status is used.
 * - Otherwise: GET → 301, non-GET (e.g. POST) → 308.
 */
export function computeRedirectStatus(
	method: string,
	redirect: RedirectConfig | undefined,
	redirectRoute: RouteData | undefined,
): number {
	return redirectRoute && typeof redirect === 'object'
		? redirect.status
		: method === 'GET'
			? 301
			: 308;
}

/**
 * Resolves the final redirect target URL by substituting dynamic params into
 * the redirect string (e.g. `/[slug]/page` → `/hello/page`).
 *
 * When `redirectRoute` is provided its route generator is used; otherwise params
 * are substituted manually into the string redirect target, or after the host of
 * an external URL.
 */
export function resolveRedirectTarget(
	params: Params,
	redirect: RedirectConfig | undefined,
	redirectRoute: RouteData | undefined,
	trailingSlash: 'always' | 'never' | 'ignore',
): string {
	if (typeof redirectRoute !== 'undefined') {
		const generate = getRouteGenerator(redirectRoute.segments, trailingSlash);
		return generate(params) || redirectRoute?.pathname || '/';
	} else if (typeof redirect === 'undefined') {
		return '/';
	} else if (typeof redirect === 'object' && !redirectIsExternal(redirect)) {
		return redirect.destination;
	}
	const destination = typeof redirect === 'string' ? redirect : redirect.destination;
	// A param in the host could send visitors to another site, e.g. `evil.com\`.
	const pathStart = redirectIsExternal(redirect) ? getExternalPathStart(destination) : 0;
	let target = destination.slice(pathStart);
	for (const param of Object.keys(params)) {
		const paramValue = params[param]!;
		// Pass a replacer so `$`-prefixed sequences in the param value are inserted literally (#18010)
		target = target
			.replaceAll(`[${param}]`, () => paramValue)
			.replaceAll(`[...${param}]`, () => paramValue);
	}
	return destination.slice(0, pathStart) + target;
}

function getExternalPathStart(url: string): number {
	const authorityStart = url.indexOf('//') + 2;
	const authorityLength = url.slice(authorityStart).search(/[/?#]/);
	return authorityLength === -1 ? url.length : authorityStart + authorityLength;
}

export async function renderRedirect(state: FetchState) {
	markFeatureUsed(state.manifest, FetchFeatures.redirects);
	const routeData = state.routeData!;
	const { redirect, redirectRoute } = routeData;
	const status = computeRedirectStatus(state.request.method, redirect, redirectRoute);
	const target = resolveRedirectTarget(
		state.params!,
		redirect,
		redirectRoute,
		state.manifest.trailingSlash,
	);
	if (redirect && redirectIsExternal(redirect)) {
		return Response.redirect(target, status);
	}
	return new Response(null, { status, headers: { location: encodeURI(target) } });
}

/**
 * Renders the redirect `Response` when the matched route is a redirect, or
 * returns `undefined` so the caller continues processing. Returns an empty
 * `400` when the request path is over-encoded.
 */
export function handleRedirects(state: FetchState): Promise<Response> | undefined {
	const invalidEncodingResponse = rejectInvalidEncoding(state);
	if (invalidEncodingResponse) {
		return Promise.resolve(invalidEncodingResponse);
	}
	if (state.routeData?.type === 'redirect') {
		return renderRedirect(state);
	}
	return undefined;
}
