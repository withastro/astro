---
'astro': patch
---

Fixes a slowdown at the end of static builds with many redirects and generated pages, where Astro spent time proportional to pages × routes before finishing the build
