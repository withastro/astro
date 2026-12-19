---
'astro': patch
---

Fixes the published type declarations so they no longer reference internal interfaces that are missing from the emitted `.d.ts` files. Projects that type-check with `skipLibCheck: false` reported `TS2304` for `AstroAdapterClientConfig` and `ContextProvider`.
