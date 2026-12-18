import { defineConfig } from 'astro/config';

export default defineConfig({
	experimental: {
		collectionStorageDrivers: true,
		standardSchema: true,
	},
});
