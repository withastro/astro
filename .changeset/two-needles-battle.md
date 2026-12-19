---
'@astrojs/react': patch
---

Adds `astro@^7.4.9` as a peer dependency. Older versions of Astro don't apply the React renderer's dependency settings, which prevented React islands from hydrating in `astro dev`
