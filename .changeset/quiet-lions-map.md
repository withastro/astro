---
'@astrojs/ts-content-mapper': minor
---

Handles `.astro` files by default, so you no longer need to list the extension when adding the content mapper to your `tsconfig.json`:

```json
{
  "contentMappers": [{ "package": "@astrojs/ts-content-mapper" }]
}
```
