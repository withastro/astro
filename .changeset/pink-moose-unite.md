---
'astro': patch
---

Fixes the dev toolbar audit `a11y-no-noninteractive-tabindex` rule reporting non-interactive elements with a negative `tabindex`, such as a skip link target with `tabindex="-1"`
