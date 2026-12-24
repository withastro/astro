---
'@astrojs/ts-content-mapper': patch
---

Declares `.astro` as the default extension in `package.json`, so projects on TypeScript 7.1 RC and later can register `{ "package": "@astrojs/ts-content-mapper" }` in `tsconfig.json` without listing `extensions`.
