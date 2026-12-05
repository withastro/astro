---
'astro': patch
'@astrojs/runtime': patch
---

Fixes a page that sets `Astro.response.status` to `204`, `205` or `304` failing with `TypeError: Response constructor: Invalid response status code`, and the same failure for a `304` redirect in a project with a `src/pages/3xx.astro`. Those statuses are now sent without a body
