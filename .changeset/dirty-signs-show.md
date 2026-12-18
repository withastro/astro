---
'astro': patch
---

Fixes `context.csp` methods having no effect when called from middleware before `next()`
