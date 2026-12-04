---
'astro': patch
---

Fixes `astro dev` returning a 404 for `getStaticPaths()` pages whose params contain characters such as `+`, `&` or `=` when the URL is built with `encodeURIComponent()`. `Astro.params` now contains the decoded value, matching the built page.
