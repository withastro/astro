---
'@astrojs/runtime': patch
---

Fixes a bug where the `multiple` and `ismap` HTML attributes were rendered as `multiple="false"` and `ismap="false"` instead of being omitted when set to `false`.
