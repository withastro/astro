---
'astro': patch
---

Fixes a bug where calling `Astro.cookies.set()` or `Astro.cookies.delete()` more than once for the same cookie name with a different `path`, `domain`, or `partitioned` option sent only the last `Set-Cookie` header. For example, deleting a `session` cookie on both `/` and `/admin` now clears both cookies.
