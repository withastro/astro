---
'astro': patch
'@astrojs/markdown-satteri': patch
'@astrojs/markdown-remark': patch
---

Fixes a `URIError` crash when an image URL or path contains malformed percent-encoding, including in Markdown and MDX
