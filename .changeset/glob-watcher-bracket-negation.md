---
'astro': patch
---

Fixes the `glob()` loader's dev watcher ignoring changes to files matched by a bracket negation pattern such as `[!_]*.yaml`
