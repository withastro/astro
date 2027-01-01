---
'astro': patch
---

Fixes `paginate()` silently generating wrong pages for an invalid `pageSize`. A negative or fractional `pageSize` now throws an error instead of dropping or duplicating items across pages; `pageSize` must be a positive integer or `Infinity`.
