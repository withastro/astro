---
'@astrojs/solid-js-renderer': patch
---

Fixes Solid islands that hydrate after another island (for example with `client:visible` or `client:idle`) being re-rendered from scratch instead of hydrating, and `client:only` Solid islands missing kebab-case named slots such as `slot="named-slot"`
