---
'astro': patch
'@astrojs/internal-helpers': patch
---

Fixes `allowedDomains` port matching for case-insensitive `X-Forwarded-Proto` values
