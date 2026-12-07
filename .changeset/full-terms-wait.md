---
'@astrojs/runtime': patch
---

Fixes framework islands in MDX that could run before their renderer's hydration script, for example a Solid island using `lazy()` throwing `_$HY is not defined`
