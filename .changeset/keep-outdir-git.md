---
'astro': patch
---

Fixes `astro build` deleting a `.git` directory inside `outDir` when emptying the output directory. The skip list was built from the string `'.git'` instead of an array, so it contained single characters and never matched `.git`.
