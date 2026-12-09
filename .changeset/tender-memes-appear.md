---
'astro': patch
---

Fixes `ActionError.message` being dropped during serialization when passed as an island prop or hydrated through React `useActionState()`
