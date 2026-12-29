---
'astro': patch
---

Fixes a bug where modules that read the whole `import.meta.env` object, such as the Actions runtime, inlined unrelated private environment variables (for example `CI` or `AUTH`) into the server bundle when their names appeared inside other identifiers
