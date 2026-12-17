---
'astro': patch
---

Adds support for `getCacheKey()` export for prerendered static pages and endpoints when `experimental.incrementalBuild` is enabled.

The `getCacheKey()` function can be synchronous or asynchronous. Return a string or a number to make the route cacheable, or `undefined` to skip caching for the current build.
