---
'@astrojs/partytown': patch
---

Fixes Partytown serving files outside its configured URL prefix in development and returning the full file for single-byte requests starting at zero. Simplifies the development middleware and removes the direct dependency on `mrmime`.
