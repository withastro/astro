---
'@astrojs/vite-plugin-astro': patch
---

Fixes rendering in a build with a minified server environment, where the component assets manifest was never written into the server output
