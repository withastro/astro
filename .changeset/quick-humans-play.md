---
'astro': patch
'@astrojs/runtime': patch
---

Fixes HTML escaping of non-string values in template expressions and JSX/MDX. Objects that stringify to text, such as an `Error` or a boxed `String`, are now escaped instead of being rendered as raw HTML
