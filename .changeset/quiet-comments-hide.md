---
'astro': patch
---

Fixes a bug where mentioning `import.meta.env` in a comment caused private environment variables to be inlined into the server bundle
