---
'@astrojs/runtime': patch
'astro': patch
---

Fixes plain objects with an `astro:jsx` property (for example, data from `JSON.parse()`) being rendered as HTML elements instead of as text in templates, JSX, and MDX
