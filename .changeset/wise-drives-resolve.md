---
'astro': patch
---

Fixes Windows drive-letter paths, such as `C:/project/src/content`, passed as the `glob()` loader's `base` or to the `file()` loader. They were parsed as URLs with a `c:` scheme and failed to load.
