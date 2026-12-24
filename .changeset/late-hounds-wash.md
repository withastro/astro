---
'astro': patch
---

Fixes a bug where a value passed to `session.set()` was not saved if the same key was deleted with `session.delete()` earlier in the same request
