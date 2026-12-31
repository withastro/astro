---
'@astrojs/rss': patch
---

Speeds up `pagesGlobToRssItems()` by reusing the same validation schema across pages.
