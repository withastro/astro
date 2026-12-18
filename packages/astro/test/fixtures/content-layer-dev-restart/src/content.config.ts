import { defineCollection } from 'astro:content';
import { experimental_image as image } from 'astro/content/fields';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const blog = defineCollection({
	loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
	schema: z.object({
		title: z.string(),
		// A root-absolute path requires Vite's resolver after a dev server restart.
		cover: z.string().transform((src) => image(src)),
	}),
});

// Lets tests simulate a loader failure during the sync that follows a restart.
const flaky = defineCollection({
	loader: async () => {
		if ((globalThis as any).__throwInFlakyLoader) {
			throw new Error('Flaky loader failed');
		}
		return [];
	},
});

export const collections = { blog, flaky };
