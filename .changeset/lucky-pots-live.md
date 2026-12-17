---
'astro': patch
---

Fixes a duplicate, unused copy of the route list in production server bundles, which reduces server entry size and cold-start time for projects with many routes
