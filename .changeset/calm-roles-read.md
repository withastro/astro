---
'astro': patch
---

Fixes the dev toolbar audit `a11y-unknown-role` rule, which reported valid `doc-*` and `graphics-*` roles and `role` values with fallback roles such as `role="none presentation"`, and did not report abstract roles such as `widget`
