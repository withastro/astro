---
'astro': patch
'@astrojs/runtime': patch
'@astrojs/vue': patch
'@astrojs/vue-renderer': patch
---

Fixes a bug where values that are not components, such as plain objects from parsed JSON or built-in functions like `Object`, could be passed to the only installed framework renderer when used as a component. They now throw the usual "no matching renderer" error, and `@astrojs/vue` only claims objects with a compiled `ssrRender` or `setup` function.
