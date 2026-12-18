---
'astro': patch
---

Fixes a shared stylesheet being inlined twice into prerendered pages when an on-demand page imports the same CSS and `build.inlineStylesheets` is `'always'`
