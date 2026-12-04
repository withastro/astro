---
'@astrojs/react-renderer': patch
---

Fixes hydration errors with `experimentalReactChildren` when children start or end with a no-break space or another Unicode space, or contain `&nbsp;` or `&#10;` between top-level elements
