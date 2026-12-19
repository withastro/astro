---
'@astrojs/node': patch
---

Fixes a bug where hashed `_astro` assets served by the standalone server lost their `immutable` `Cache-Control` header on `HEAD` and `304 Not Modified` responses
