---
'astro': patch
---

Fixes pages built without their CSS when `astro build` runs from a project root reached through a symlink, a Windows junction, or a path typed with different casing
