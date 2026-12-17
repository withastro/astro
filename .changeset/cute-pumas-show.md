---
'astro': patch
---

Fixes optimized font fallbacks being measured on a `unicode-range` slice without Latin characters (eg. CJK fonts like Noto Sans JP), which produced an oversized `size-adjust`
