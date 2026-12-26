---
'astro': patch
---

Fixes a bug where a prerendered page could lose a component's scoped styles when an on-demand route imported the same stylesheet without rendering that component
