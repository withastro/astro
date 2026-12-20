---
'astro': patch
---

Validate `vite.envPrefix` against `access: "secret"` env schema variables even when the prefix is not set, since the default `PUBLIC_` prefix is what Vite exposes to client bundles.
