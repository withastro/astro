---
'astro': patch
---

Fixes the `prerender` fallback so a route whose `prerender` value is reset to `undefined` in the `astro:route:setup` hook uses the project default again, instead of switching the build output to `server`
