---
"astro": minor
"@astrojs/runtime": patch
"@astrojs/netlify": patch
"@astrojs/vercel": patch
---

Adds a `serverIslands.routePrefix` config option to customize the path prefix of server island requests.

By default, Astro serves server island to a URL starting with `/_server-islands/`. This means that multiple applications sharing the same domain all use this prefix. When your server or hosting platform routes requests to each application based on its path, it cannot determine which application a server island request belongs to.

You can now define a unique prefix for each application to route its server island requests. The value must begin and end with `/`. When you configure a `base` path, Astro appends it before this prefix.

The following example loads the server islands of an app from URLs starting with `/app1/_internal-islands/`:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';

export default defineConfig({
  serverIslands: {
    routePrefix: '/app1/_internal-islands/',
  },
});
```
