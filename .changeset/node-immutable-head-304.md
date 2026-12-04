---
'@astrojs/node': patch
---

Fixes `HEAD` requests and `304 Not Modified` responses for hashed assets in `/_astro/` not including the `Cache-Control: public, max-age=31536000, immutable` header in standalone mode
