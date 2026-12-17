import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const docs = defineCollection({
	loader: glob({ pattern: '**/*.mdx', base: './src/content/docs' }),
	schema: z.object({
		title: z.string(),
		includePartial: z.boolean().optional(),
	}),
});

const partials = defineCollection({
	loader: glob({ pattern: '**/*.mdx', base: './src/content/partials' }),
	schema: z.object({
		label: z.string(),
	}),
});

export const collections = { docs, partials };
