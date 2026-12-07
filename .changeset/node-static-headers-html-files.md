---
'@astrojs/node': patch
---

Fixes `staticHeaders` so a prerendered page requested by its `.html` output file (e.g. `/index.html` or `/docs/index.html`) receives the same headers, such as `Content-Security-Policy`, as its clean URL
