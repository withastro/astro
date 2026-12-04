---
'astro': patch
---

Speeds up the end of static builds on sites with many routes and generated paths, such as thousands of redirects. Copying each page's `distURL` to the `astro:build:done` routes no longer scans every route for every generated path.
