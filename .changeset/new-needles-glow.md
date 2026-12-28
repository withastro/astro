---
'astro': patch
---

Fixes streaming endpoints that export `GET` but not `HEAD` continuing to run after a `HEAD` request. Astro now cancels the response body it discards for `HEAD` requests and, with the Node adapter, aborts `request.signal` first.
