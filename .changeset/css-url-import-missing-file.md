---
'astro': patch
---

Fixes stylesheets imported with `?url` missing from the build output when another page or component imports the same file without `?url`. The page linked a file that answered 404.
