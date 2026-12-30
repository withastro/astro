---
'astro': patch
---

Improves `experimental.incrementalBuild` performance when a page must re-render but its content file is unchanged, such as when its `cacheKey` covers other data. The build now adds only the content those pages need to the bundle, instead of bundling all content again.
