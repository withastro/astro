---
'astro': patch
---

Fixes CSS loaded twice when a hydrated or `client:only` island imports styles the page already has from the server render, alongside styles of its own. The client build now splits CSS into chunks by the pages that load it, so a page never gets the same rule from both builds. Your `manualChunks` or `advancedChunks` client options are still applied.
