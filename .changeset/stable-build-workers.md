---
'astro': minor
---

Adds the `build.workers` option to prerender pages on several CPU cores

Parallel prerendering, introduced in Astro 7.4 as the experimental `parallelPrerender` flag, is now stable. Set `build.workers` to the number of CPU cores Astro should use when prerendering pages during `astro build`. This can make builds of large sites much faster, at the cost of more memory:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';

export default defineConfig({
  build: {
    workers: 4,
  },
});
```

By default, Astro prerenders pages on a single CPU core, as before.

#### Upgrading from `experimental.parallelPrerender`

If you were using the experimental flag, remove it from your Astro config and set `build.workers` instead:

```diff
// astro.config.mjs
import { defineConfig } from 'astro/config';

export default defineConfig({
-  experimental: {
-    parallelPrerender: { workers: 4 },
-  },
+  build: {
+    workers: 4,
+  },
});
```
