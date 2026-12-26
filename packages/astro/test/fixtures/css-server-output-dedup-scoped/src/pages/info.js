import { site } from '../site.js';

export const prerender = false;
export const GET = () => new Response(site.title);
