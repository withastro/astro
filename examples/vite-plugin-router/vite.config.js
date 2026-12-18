import astro from '@astrojs/vite-plugin-astro';
import router from '@astrojs/vite-plugin-router';
import { defineConfig } from 'vite';

// Astro's file-based routing in a plain Vite project: `astro()` compiles the `.astro` files and
// `router()` serves and builds the pages and endpoints in `src/pages/`.
export default defineConfig({
	plugins: [router(), astro()],
});
