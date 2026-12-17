---
'astro': patch
---

Fixes `<ClientRouter />` loading a `data:` URL script after a navigation to a page with an inline module script. A Content-Security-Policy without `data:` in `script-src` blocked it, and in Firefox `astro:page-load` then fired before the page's inline module scripts had run.
