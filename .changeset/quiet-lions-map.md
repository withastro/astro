---
'@astrojs/ts-content-mapper': minor
---

Declares `.astro` as the default extension in the content mapper manifest, so a `tsconfig.json` entry no longer needs an `extensions` field:

```json
{
  "contentMappers": [{ "package": "@astrojs/ts-content-mapper" }]
}
```
