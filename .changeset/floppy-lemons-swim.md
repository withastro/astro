---
'astro': patch
---

Fixes an `ENAMETOOLONG` build error when optimizing images with very long filenames, such as remote images whose URLs end in a long path segment. Generated image filenames are now truncated when needed to fit within filesystem limits.
