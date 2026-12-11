---
'astro': patch
---

Fixes a dev server error (`Unable to resolve [...?astro&type=script...]`) that broke every request after saving a file when a custom `src/fetch.ts` was used together with an integration that triggers a server-side full reload, such as `@astrojs/solid-js`
