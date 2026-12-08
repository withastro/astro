---
'astro': patch
---

Fixes `security.csp` omitting `style-src` hashes for stylesheets inlined by content collection entries, such as CSS from components used inside MDX
