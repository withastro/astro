---
'@astrojs/internal-helpers': patch
'astro': patch
---

Fixes attributes passed to the `<Code />` component, such as `title`, ending a surrounding `<noscript>` or `<iframe>` element early when their value contains its closing tag. `<` is now escaped in these attribute values
