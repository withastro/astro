---
'astro': patch
---

Fixes `astro add cloudflare` with pnpm 11 for projects that already set `workerd` in `allowBuilds`. The command no longer fails when the project denies the `workerd` build script, and no longer changes that choice to `true`
