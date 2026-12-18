import { defineConfig } from 'astro/config';
import { testImageService } from '../../test-image-service.ts';

// https://astro.build/config
export default defineConfig({
	experimental: { standardSchema: true },
	image: {
		service: testImageService(),
	},
});
