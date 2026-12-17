---
'@astrojs/sitemap': patch
---

Improves sitemap generation performance for large sites. URLs are now sorted with a shared collator, and i18n alternate links are grouped in a single pass instead of scanning every URL for each page.
