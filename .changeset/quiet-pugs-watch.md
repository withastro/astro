---
'@astrojs/vite-plugin-astro': patch
---

Invalidates per-route dev CSS virtual modules when a file-only HMR module imported by a stylesheet changes, so routes other than the edited page serve fresh inline CSS
