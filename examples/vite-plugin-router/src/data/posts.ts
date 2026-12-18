export interface Post {
	slug: string;
	title: string;
	body: string;
}

export const posts: Post[] = [
	{
		slug: 'hello-vite',
		title: 'Hello, Vite',
		body: 'This page is an Astro component in src/pages/, served by router() in a plain Vite project.',
	},
	{
		slug: 'static-paths',
		title: 'Static paths',
		body: 'Each post is a path that getStaticPaths() returns from src/pages/blog/[slug].astro.',
	},
];
