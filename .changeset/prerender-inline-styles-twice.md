---
'astro': patch
---

Fixes a prerendered page inlining a shared stylesheet twice when `build.inlineStylesheets` is `"always"` and an on-demand page imports the same CSS. The inline step now only adds a stylesheet to the pages the current build environment renders, so the SSR build no longer appends its copy to a prerendered page.
