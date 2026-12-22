---
'astro': patch
---

Document that `security.csp` emits its CSP `<meta>` at the end of `<head>`, so earlier head scripts are not covered; recommend an HTTP header for whole-document enforcement (#18606).
