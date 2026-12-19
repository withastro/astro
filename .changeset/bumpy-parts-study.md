---
'astro': patch
---

Fixes static builds including images that are imported in prerendered pages (for example through `import.meta.glob()`) but whose `src` is never used
