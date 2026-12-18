import { posts } from '../data/posts.ts';

// An endpoint: prerendered to `dist/posts.json` by `vite build`.
export function GET() {
	return Response.json(posts.map(({ slug, title }) => ({ slug, title })));
}
