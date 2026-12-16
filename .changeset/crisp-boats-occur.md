---
'@astrojs/vite-plugin-astro': patch
---

Fixes islands failing to hydrate in dev when a server environment prebundles dependencies, such as with `@cloudflare/vite-plugin`. The `renderer-url` of an island now points at the browser build of the renderer.
