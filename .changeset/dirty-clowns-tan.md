---
'@astrojs/react': patch
---

Fixes a bug where `getActionState()` failed with a 500 error when `useActionState()` started with an `undefined` initial state, and now returns `undefined`
