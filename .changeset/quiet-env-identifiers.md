---
'astro': patch
---

Fixes unrelated build-time environment variables (such as `CI` or `_`) being inlined into the server bundle when a module reads the `import.meta.env` object, for example in the Actions runtime
