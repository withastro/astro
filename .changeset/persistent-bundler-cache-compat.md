---
'astro': patch
'@astrojs/mdx': patch
'@astrojs/vite-plugin-astro': patch
'@astrojs/internal-helpers': patch
---

Prepares Astro and MDX build plugins for persistent bundler scan caches and narrows `transform` hook filters so non-matching modules bypass unnecessary JS hooks in Rolldown.
