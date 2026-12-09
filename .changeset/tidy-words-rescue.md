---
'astro': patch
'@astrojs/internal-helpers': patch
---

Fixes `security.allowedDomains` entries with a `port` rejecting requests whose `X-Forwarded-Proto` header is uppercase (e.g. `HTTPS`)
