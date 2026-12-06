---
'@astrojs/rss': patch
---

Fixes item links with a query string or fragment: `/post?utm_source=rss` was written as `/post?utm_source=rss/`, and a `//` inside the query was collapsed to `/`. Only the path of a relative link is normalized now
