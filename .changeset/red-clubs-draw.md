---
'@astrojs/runtime': patch
'astro': patch
---

Fixes dynamic attribute values containing a closing tag such as `</noscript>` ending the surrounding `<noscript>` or `<iframe>` element early. Astro now escapes `<` in attribute values, in addition to `&` and `"`
