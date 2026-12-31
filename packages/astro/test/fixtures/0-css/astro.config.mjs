import react from '@astrojs/react';
import svelte from '@astrojs/svelte';
import vue from '@astrojs/vue';
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
    integrations: [react(), svelte(), vue()],
    vite: {
        css: {
            preprocessorOptions: {
                scss: { silenceDeprecations: ['import'] },
            },
        },
        build: {
            assetsInlineLimit: 0,
        },
    },
});

