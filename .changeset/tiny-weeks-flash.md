---
'@astrojs/runtime': patch
---

Fixes `security.csp` sending a `content-security-policy` header in `astro dev` when the adapter uses `staticHeaders`, which blocked styles and scripts injected by the dev server
