import vercel from '@astrojs/vercel';
import { defineConfig } from 'astro/config';

export default defineConfig({
	output: "server",
	adapter: vercel({
		// ISR enabled, all ISR configs use defaults
		isr: true,
	})
});
