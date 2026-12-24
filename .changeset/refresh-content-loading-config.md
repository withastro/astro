---
'astro': patch
---

Fixes `refreshContent()` doing nothing when an integration calls it while the content config is being reloaded in `astro dev`. The call now waits for the config to finish loading and then syncs the requested loaders.
