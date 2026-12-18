---
'@astrojs/runtime': patch
---

Fixes `set:html` escaping objects that have a string representation. These objects render as raw HTML again, using their string form
