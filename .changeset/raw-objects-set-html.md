---
'@astrojs/runtime': patch
---

Fixes `set:html` escaping non-string values such as a unified `VFile` or a DOM element. These values render as raw HTML again, using their string form
