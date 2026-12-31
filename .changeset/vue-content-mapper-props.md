---
'astro': patch
---

Fixes type checking of props passed to Vue components in `.astro` files when using `@astrojs/ts-content-mapper` with `@vue/content-mapper`, and makes `ComponentProps` accept these components
