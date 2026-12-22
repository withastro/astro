---
'astro': patch
---

Fixes Astro's published type declarations referencing `AstroAdapterClientConfig`, `ContextProvider`, and `SyncOptions['fs']` without declaring them, which caused errors when type-checking with `skipLibCheck: false`
