import type { APIRoute, GetCacheKey } from 'astro';
import { FEED_TITLE, FEED_VERSION } from '../data/feed.ts';

export const getCacheKey: GetCacheKey = async () => FEED_VERSION;

export const GET: APIRoute = () => {
	return new Response(`<rss><title>${FEED_TITLE}</title></rss>`, {
		headers: { 'content-type': 'application/xml' },
	});
};
