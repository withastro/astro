---
'@astrojs/runtime': patch
'astro': patch
---

Fixes `<astro-island>` attributes such as `component-export` and `component-url` not being HTML-escaped when rendering hydrated framework components
