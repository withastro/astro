---
'@astrojs/node': patch
---

Fixes `staticHeaders` so the prerendered 404 page includes its `Content-Security-Policy` header when served for an unknown path
