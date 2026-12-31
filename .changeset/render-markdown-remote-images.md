---
'astro': patch
---

Fixes remote images missing their `src` in Markdown rendered with a content loader's `renderMarkdown()`, when the entry has no `filePath` and the image's host is allowed in `image.domains` or `image.remotePatterns`
