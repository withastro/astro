---
'astro': patch
---

Adds a documented way for Vite plugins to mark a module as data when `experimental.incrementalBuild` is enabled

When one module holds data for many pages, any change to it re-renders every page that imports it. A plugin can now return `meta` with the module to leave it out of those pages' dependency hashes:

```ts
import type { IncrementalBuildModuleMeta } from 'astro';

const meta: IncrementalBuildModuleMeta = { astroIncremental: { kind: 'content-data' } };

// In the plugin's `load()` or `transform()` hook
return { code, meta };
```

A change to the module no longer re-renders those pages, so include the data each page uses in its `cacheKey`.
