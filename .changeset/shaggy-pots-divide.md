---
'astro': patch
---

Fixes rewrites from middleware with `next()` so that actions and endpoints use the rewritten route. Previously, an action targeted by the original request could still run, and an endpoint reached through the rewrite received the original `url`, `request`, `routePattern`, and `params`.
