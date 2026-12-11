---
'astro': patch
---

Fixes prefetching throwing a `TypeError` in browsers that expose `navigator.connection` as `null`, such as Samsung Internet
