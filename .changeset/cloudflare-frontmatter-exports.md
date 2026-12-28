---
'@astrojs/cloudflare': patch
---

Fixes the dev server failing to scan dependencies, and skipping pre-bundling, when a page's frontmatter contains an `export` such as `export const prerender = false` or `getStaticPaths()` and Vite 8.4.6 or later is installed
