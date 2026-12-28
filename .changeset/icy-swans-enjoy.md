---
'@astrojs/cloudflare': patch
---

Fixes static asset fallback following redirects from the assets binding inside the Worker. Redirects such as trailing-slash normalization are now returned to the browser, matching how Cloudflare serves assets without a Worker
