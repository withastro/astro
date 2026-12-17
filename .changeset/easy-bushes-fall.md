---
'astro': patch
---

Fixes TypeScript declaration files (`.d.ts`) in `src/pages` being treated as endpoints, which caused a build warning and output files in `dist/`
