---
'astro': patch
---

Fixes `security.csp` emitting `style-src` hashes for unmerged page inline stylesheets that do not match any rendered `<style>` element
