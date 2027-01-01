---
'@astrojs/react': patch
'@astrojs/react-renderer': patch
---

Declares `vite` as a dependency, which `@vitejs/plugin-react` requires as a peer. Package managers that only resolve declared dependencies can now find it.
