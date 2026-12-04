import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';
import { type } from 'arktype';
import * as v from 'valibot';
import { toStandardJsonSchema } from '@valibot/to-json-schema';

const docs = defineCollection({
	loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/docs' }),
	schema: z.object({
		title: z.string(),
	})
});

const i18n = defineCollection({
	loader: glob({ pattern: '**/*.{json,yaml,yml}', base: './src/content/i18n' }),
	schema: z.object({
		homepage: z.object({
			greeting: z.string(),
			preamble: z.string(),
		})
	}).meta({ title: 'Translations', description: 'Translation strings for the site' }),
});

const func = defineCollection({
	loader: glob({ pattern: '**/*.{json,yaml,yml}', base: './src/content/func' }),
	schema: () => z.object({
		homepage: z.object({
			greeting: z.string(),
			preamble: z.string(),
		})
	}),
});

const callable = defineCollection({
	loader: i18n.loader,
	schema: Object.assign((value: unknown) => i18n.schema.parse(value), {
		'~standard': i18n.schema['~standard'],
	}),
});

const image = defineCollection({
	loader: glob({ pattern: '**/*.{json,yaml,yml}', base: './src/content/image' }),
	schema: ({ image }) => z.object({
		homepage: z.object({
			greeting: z.string(),
			preamble: z.string(),
			image: image(),
		})
	}),
});

const authors = defineCollection({
	loader: glob({ pattern: '**/*.{json,yaml,yml}', base: './src/content/authors' }),
});

const valibot = defineCollection({
	loader: () => [],
	schema: toStandardJsonSchema(v.object({ created: v.date(), token: v.symbol() })),
});

const arktype = defineCollection({
	loader: () => [],
	schema: type({ created: 'Date', token: 'symbol' }),
});

export const collections = { docs, func, image, i18n, authors, callable, valibot, arktype };
