---
'@astrojs/netlify': patch
'@astrojs/vercel': patch
---

Adds a build warning when dependency tracing can't parse a JavaScript file. The deployment bundle might be missing dependencies that the file imports.
