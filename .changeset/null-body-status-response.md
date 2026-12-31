---
'astro': patch
'@astrojs/runtime': patch
---

Fixes a page that sets `Astro.response.status` to `204`, `205` or `304` failing with `TypeError: Response constructor: Invalid response status code`. Those statuses are now sent without a body. A `304` redirect rendered through `experimental.redirectPage` failed the same way and is fixed too
