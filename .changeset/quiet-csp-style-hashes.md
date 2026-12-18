---
'astro': patch
---

Fixes `security.csp` listing hashes in `style-src` that match no `<style>` element. A page's policy now contains the hashes of the inline styles it renders, instead of the hash of every unmerged inline stylesheet chunk in the build.
