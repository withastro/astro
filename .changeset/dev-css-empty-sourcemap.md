---
'astro': patch
---

Fixes dev server memory growing by several megabytes for every page visited on sites with large stylesheets, which could exhaust the Node.js heap
