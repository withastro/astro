---
'astro': patch
---

Fixes scoped styles not applying when the project is started from a path whose casing differs from the folder on disk (e.g. `D:\TMP\my-site` while the folder is `D:\tmp\my-site`). The project root now resolves to its on-disk path, including symlink targets.
