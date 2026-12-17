---
'astro': patch
---

Appends adapter `assetQueryParams` (such as Vercel skew protection's `?dpl=` parameter) to Vite's client `modulePreload` dependency list (`__vite__mapDeps`) so lazy `import()` chunks are not downloaded twice.
