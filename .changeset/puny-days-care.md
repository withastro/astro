---
'astro': patch
---

Fixes a bug where styles of components rendered on the server were added to the page a second time when a `client:only` island imports the same components along with styles of its own
