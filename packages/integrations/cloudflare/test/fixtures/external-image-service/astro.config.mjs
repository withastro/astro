import cloudflare from '@astrojs/cloudflare';
import { defineConfig } from 'astro/config';

export default defineConfig({
	adapter: cloudflare({
		imageService: 'cloudflare',
	}),
	output: 'server',
	image: {
		remotePatterns: [{ protocol: 'https', hostname: 'cms.example.com', pathname: '/images/**' }],
	},
});
