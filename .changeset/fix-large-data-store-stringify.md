---
'astro': patch
---

Avoids a V8 `Zone Allocation failed` crash when bundling large content data stores by serializing `jsonData` in bounded slices instead of a single `JSON.stringify` call.
