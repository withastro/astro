---
'astro': patch
---

Fixes a bug where routes that return the same array instance from `getStaticPaths()` could fail to match their paths, causing 404s in dev and `NoMatchingStaticPathFound` errors during build
