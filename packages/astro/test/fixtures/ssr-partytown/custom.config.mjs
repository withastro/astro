import partytown from '@astrojs/partytown';
import { defineConfig } from 'astro/config';

export default defineConfig({
	integrations: [partytown({ config: { lib: '/custom/' } })],
});
