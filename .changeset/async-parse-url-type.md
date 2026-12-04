---
'astro': patch
---

Fixes the `parseURL()` return type of `LocalImageService` so that an async implementation resolving to `undefined` or a transform (e.g. one that awaits `baseService.parseURL()`) type-checks correctly
