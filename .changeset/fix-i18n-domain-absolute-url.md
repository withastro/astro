---
'astro': patch
---

Fixes `getAbsoluteLocaleUrl()` removing part of the path in production builds when using `i18n.domains` and the path starts with the locale code (e.g. `/demo/` becoming `/mo/` for the `de` locale)
