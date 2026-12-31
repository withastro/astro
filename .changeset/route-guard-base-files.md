---
'astro': patch
---

Fixes `astro dev` returning a 404 for pages whose URL, including `base`, matches the path of a file in the project root. The dev server now also blocks root files such as `README.md` when they are requested under `base`.
