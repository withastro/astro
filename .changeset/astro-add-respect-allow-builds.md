---
'astro': patch
---

Preserves explicit pnpm `allowBuilds` entries (such as `workerd: false`) during `astro add` instead of overriding them with `--allow-build` or setting them to `true`
