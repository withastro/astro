---
'@astrojs/cloudflare': patch
---

Fixes the dev dependency scan failing with a parse error when a page's frontmatter contains `export` statements (for example `export const prerender = false`) with Vite 8.4.6 and later.
