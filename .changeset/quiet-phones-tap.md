---
'astro': patch
---

Fixes prefetching in browsers that expose `navigator.connection` as `null`, such as Samsung Internet. Tapping or hovering a link no longer throws a `TypeError`, and the link is prefetched as expected.
