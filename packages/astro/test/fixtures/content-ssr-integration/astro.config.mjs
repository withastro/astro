import mdx from '@astrojs/mdx';
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
	experimental: { standardSchema: true },
	integrations: [mdx()],
});
