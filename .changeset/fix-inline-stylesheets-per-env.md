---
'astro': patch
---

Fixes an issue where a shared stylesheet was inlined twice on prerendered pages when an on-demand page imported the same CSS with `build.inlineStylesheets: 'always'`.
