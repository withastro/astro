---
'astro': patch
---

Fixes `memoryCache()` starting a separate background revalidation for every request to a stale entry. Only one revalidation per entry now runs at a time during the `swr` window.
