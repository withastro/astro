---
'astro': patch
---

Adds `getCacheKey()` export support for prerendered static pages and static endpoints when `experimental.incrementalBuild` is enabled.

Static routes and endpoints can export a synchronous or asynchronous `getCacheKey()` function returning a `string | number` to participate in incremental build caching, or `undefined` to opt out for that build.
