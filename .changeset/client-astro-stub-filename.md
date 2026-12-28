---
'@astrojs/vite-plugin-astro': patch
---

Fixes the error module that `astro dev` serves when an `.astro` component is imported in client-side code. When the file path contained a quote, the generated JavaScript was invalid.
