---
'@astrojs/node': patch
---

Fixes a crash in standalone mode with `staticHeaders` enabled when a request uses an HTTP method that `Request` does not support, such as `TRACE`
