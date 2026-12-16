---
'astro': patch
'@astrojs/vite-plugin-astro': patch
---

Fixes missing CSS in production builds when the project root is accessed through a symlink or Windows junction, or when its casing differs from the path on disk on a case-insensitive filesystem
