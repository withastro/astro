import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from '@astrojs/cloudflare/entrypoints/server' with { type: 'cf-worker' };

export default defineConfig(({ mode }) => ({
	worker: {
		name: 'prerender-cloudflare-env',
		compatibilityDate: '2026-01-28',
		entrypoint,
		env: {
			ENVIRONMENT: bindings.text(mode === 'staging' ? 'staging' : 'production'),
		},
	},
}));
