---
'astro': patch
---

Skips compiling and bundling unchanged deferred content modules (such as MDX and `deferRender` Markdown entries) during static builds when `experimental.incrementalBuild` is enabled.
