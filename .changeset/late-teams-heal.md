---
'@astrojs/vercel': patch
---

Fixes a build error when using `middlewareMode: 'edge'` with middleware, or dependencies of the middleware, that use dynamic imports
