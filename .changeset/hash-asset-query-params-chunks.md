---
'astro': patch
---

Fixes client chunks keeping the same hashed file name across builds with different adapter `assetQueryParams` (e.g. Vercel skew protection's `?dpl=`), even though their contents differ. Chunks that import other chunks now get a new file name when the query parameters change.
