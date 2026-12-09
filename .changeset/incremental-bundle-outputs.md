---
'astro': patch
---

Fixes `experimental.incrementalBuild` restoring pages that link stylesheets or scripts the new build no longer emits, such as CSS that UnoCSS generates after Vite's `transform` step, or chunks renamed when another page changes how shared modules are bundled
