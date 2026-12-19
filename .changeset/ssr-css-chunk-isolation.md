---
'astro': patch
---

Fixes SSR and prerender builds attributing CSS from unrelated routes when pages share a Rolldown server chunk or when a page imported by another page (such as a partial or locale wrapper) is traversed past its virtual page entry.
