---
'astro': patch
---

Fixes `astro add cloudflare` failing with `ERR_PNPM_OVERRIDING_IGNORED_BUILT_DEPENDENCIES` on pnpm v11.23+ when `workerd` is set to `false` in `allowBuilds`. Astro now approves `workerd` in the `allowBuilds` config instead of passing `--allow-build=workerd`.
