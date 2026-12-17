---
'astro': patch
'@astrojs/runtime': patch
---

Fixes the dev toolbar and Vite HMR client not loading in `astro dev` when a page sets `<base href>` to another origin
