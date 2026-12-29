---
'astro': patch
---

Fixes `experimental.incrementalBuild` failing instead of falling back to a full content bundle when a pruned content entry error is wrapped in `Error.cause`, including across `experimental.parallelPrerender` worker threads.
