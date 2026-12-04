---
'@astrojs/ts-content-mapper': patch
---

Declares `.astro` as the mapper's default extension in its package manifest, so `tsconfig.json` can register it as `{ "package": "@astrojs/ts-content-mapper" }` without listing `extensions` on TypeScript 7.1 RC and later
