---
'astro': patch
---

Fixes duplicate chunk downloads for lazy `import()` calls when an adapter sets `assetQueryParams` (for example, `@astrojs/vercel` with `skewProtection`). Module preload URLs now include the same query parameters as the imports.
