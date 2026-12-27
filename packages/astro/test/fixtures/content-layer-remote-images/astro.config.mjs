import { defineConfig } from 'astro/config';

export default defineConfig({
	image: {
		domains: ['example.com'],
		service: { entrypoint: './src/image-service.ts' },
	},
});
