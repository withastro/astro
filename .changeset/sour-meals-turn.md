---
'astro': patch
---

Fixes the request URL on Node when the request target is not a plain path, such as an absolute-form target (`GET http://example.com/page`). Only the path and query of the target are used, and the host always comes from the validated `Host` or `X-Forwarded-Host` header
