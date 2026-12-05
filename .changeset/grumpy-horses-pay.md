---
'astro': patch
---

Fixes `Astro.cookies.set()` and `Astro.cookies.delete()` dropping earlier `Set-Cookie` headers when the same cookie name is used with a different `path`, `domain`, or `partitioned` option
