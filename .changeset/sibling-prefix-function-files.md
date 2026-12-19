---
'@astrojs/internal-helpers': patch
'@astrojs/vercel': patch
'@astrojs/netlify': patch
---

Fixes server function bundling copying dependencies outside the function folder when they live in a sibling directory whose name starts with the same prefix (e.g. `site/` and `site-lib/`)
