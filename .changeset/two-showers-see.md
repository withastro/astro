---
'@astrojs/runtime': patch
'astro': patch
---

Fixes `Buffer` and `Uint8Array` values inside HTML elements and `set:text` in MDX pages being rendered as raw HTML instead of escaped text
