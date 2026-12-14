---
'astro': patch
---

Fixes `<ClientRouter />` triggering a Content-Security-Policy violation on navigations to pages with inline module scripts when `script-src` does not allow `data:`, and ensures `astro:page-load` fires after those scripts run in Firefox
