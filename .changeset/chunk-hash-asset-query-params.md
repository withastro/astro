---
'astro': patch
---

Fixes client chunks keeping the same hashed file name across builds while `assetQueryParams` (such as `?dpl=` from Vercel skew protection) changes the imports inside them. Chunks that import other chunks now get a new file name when the query changes, so a cached copy from a previous deployment can no longer be served under the same name. Chunks without imports keep their name.
