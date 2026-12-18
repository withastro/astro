---
'@astrojs/node': patch
---

Fixes `staticHeaders` so that the prerendered 404 and 500 pages include their headers, such as `Content-Security-Policy`, when they are served as the error response for another path
