import { defineCollection } from 'astro:content';

const posts = defineCollection({
	loader: {
		name: 'remote-posts',
		load: async ({ store, renderMarkdown }) => {
			store.set({
				id: 'post',
				data: {},
				rendered: await renderMarkdown('![A remote image](https://example.com/image.png)'),
			});
		},
	},
});

export const collections = { posts };
