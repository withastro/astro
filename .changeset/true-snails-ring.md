---
'@astrojs/runtime': patch
---

Improves server rendering performance for pages that render many components, such as MDX `<Content />` instances, by reducing the fixed setup cost of each component render
