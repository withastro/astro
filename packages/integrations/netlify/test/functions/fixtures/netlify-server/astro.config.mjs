import netlify from '@astrojs/netlify';
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'server',
  adapter: netlify({
    onDemandRendering: 'server',
    includeFiles: ['./files/data.txt'],
    cacheOnDemandPages: true,
  }),
  redirects: {
    '/people/[name]': '/team/[name]',
  },
  site: `http://example.com`,
});
