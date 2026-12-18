import type { APIRoute, GetCacheKey } from 'astro';

export const getCacheKey: GetCacheKey = () => undefined;

export const GET: APIRoute = () => {
	return new Response(JSON.stringify({ status: 'fresh' }), {
		headers: { 'content-type': 'application/json' },
	});
};
