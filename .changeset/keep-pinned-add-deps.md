---
'astro': patch
---

Fixes `astro add` replacing a dependency pinned to an exact version in `package.json` with a caret range. Exactly pinned dependencies are now kept as they are, unless a pinned peer dependency doesn't satisfy the integration's requirements.
