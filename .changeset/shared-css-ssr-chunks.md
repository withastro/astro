---
'astro': patch
---

Fixes a bug where a stylesheet shared by prerendered and on-demand rendered pages was emitted twice when the on-demand pages also shared other CSS. The on-demand pages now link the same stylesheet as the prerendered pages
