---
'astro': patch
---

Fixes the `glob()` and `file()` content loaders failing on Windows when given an absolute path such as `C:/project/src/content`, which was wrongly parsed as a URL with a `c:` scheme.
