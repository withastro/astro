---
'astro': patch
---

Fixes islands from renderers with an inline hydration script, such as `@astrojs/solid-js`, failing to hydrate when `security.csp` is enabled. Astro now adds the hydration script's hash to `script-src` automatically.
