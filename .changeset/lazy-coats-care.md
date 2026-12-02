---
'@astrojs/vercel': patch
---

Fixes edge middleware serving one route's CDN-cached response for other on-demand routes. Requests forwarded to the serverless function now include the original path in their URL, so cacheable responses (e.g. from `Astro.cache.set()`) are cached per route.
