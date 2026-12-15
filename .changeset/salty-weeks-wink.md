---
'@astrojs/node': patch
---

Fixes the standalone server applying the `/.well-known/` dotfile rule and the immutable `Cache-Control` header to files reached through percent-encoded dot segments (e.g. `/_astro/%2e%2e/page/`)
