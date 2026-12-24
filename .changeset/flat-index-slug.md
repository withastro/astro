---
'astro': patch
---

Fixes a bug where prerendering a dynamic route ending in `/index` could render the parent page or fail with a missing parameter when `build.format` was `'file'` or `'preserve'`.
