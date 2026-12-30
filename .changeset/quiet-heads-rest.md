---
'astro': patch
---

Fixes a crash in `astro dev` and in adapters such as `@astrojs/vercel` and `@astrojs/netlify` when a `HEAD` request reaches a streaming endpoint that stops its stream on `request.signal`
