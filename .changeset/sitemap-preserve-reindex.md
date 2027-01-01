---
'@astrojs/sitemap': patch
---

Fixes truncated dynamic i18n fallback URLs for pages whose slugs end in `index`, such as `/blog/reindex`, when building HTML files.
