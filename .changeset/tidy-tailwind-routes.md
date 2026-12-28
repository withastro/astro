---
'@astrojs/vite-plugin-astro': patch
---

Fixes stale inline styles in development when a stylesheet that watches source files (such as Tailwind's) changes after editing a file that only one route imports. Other routes now render the updated CSS, so `<ClientRouter />` navigations no longer drop newly added classes.
