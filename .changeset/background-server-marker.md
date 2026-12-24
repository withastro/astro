---
'astro': patch
---

Fixes `astro dev status`, `astro dev logs`, and the `astro preview` equivalents treating a foreground server started with `ASTRO_DEV_BACKGROUND=1` or `ASTRO_PREVIEW_BACKGROUND=1` as a background server
