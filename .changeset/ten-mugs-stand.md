---
'astro': patch
---

Fixes a false positive in the dev toolbar `a11y-missing-attribute` audit where `<object>` and `<area>` elements were reported unless all alternative accessible-name attributes were present simultaneously
