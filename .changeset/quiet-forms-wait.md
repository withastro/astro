---
'@astrojs/react-renderer': patch
'@astrojs/react': patch
---

Fixes a hydration error with `experimentalDisableStreaming` when a `useActionState()` form is submitted before its island hydrates
