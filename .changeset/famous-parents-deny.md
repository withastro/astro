---
"astro": minor
"@astrojs/runtime": patch
"@astrojs/netlify": patch
"@astrojs/vercel": patch
---

Adds a `serverIslands.routePrefix` config option to customize the path prefix of server island requests.

By default, Astro serves server islands under `/_server-islands/`. If multiple apps on the same domain use this prefix and your hosting platform routes requests by path, it cannot tell which app should handle an island request.

Give each app a unique prefix so its server island requests reach the app that rendered the page. The prefix must begin and end with `/`. Astro places it after the configured `base` path. The Netlify adapter includes the custom prefix in skew protection, and the Vercel adapter keeps server island requests out of ISR.

The following example loads server islands from URLs starting with `/app1/_internal-islands/`:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';

export default defineConfig({
  serverIslands: {
    routePrefix: '/app1/_internal-islands/',
  },
});
```
