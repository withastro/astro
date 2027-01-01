---
'astro': patch
'@astrojs/internal-helpers': patch
---

Fixes `image.domains`, `image.remotePatterns` and `security.allowedDomains` entries with an uppercase hostname never matching, so remote images and forwarded headers for those hosts were rejected
