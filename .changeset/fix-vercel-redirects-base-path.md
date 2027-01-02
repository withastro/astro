---
'@astrojs/vercel': patch
---

Fixes redirect source paths generated when `base` is configured without a trailing slash (e.g. `base: '/docs'` with `trailingSlash: 'ignore'` or `'never'`), so redirect rules preserve the `/` separator between `base` and the route path instead of concatenating them into paths like `/docsold`.
