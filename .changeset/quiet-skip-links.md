---
'astro': patch
---

Fixes a false positive in the dev toolbar audit where the `a11y-no-noninteractive-tabindex` rule reported non-interactive elements with a negative `tabindex`, such as skip link targets with `tabindex="-1"`
