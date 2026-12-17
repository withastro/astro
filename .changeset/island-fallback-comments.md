---
'@astrojs/runtime': patch
---

Fixes server island fallback content not being fully removed when the fallback contains HTML comments, for example a Svelte or Vue component used as the fallback, or `set:html` content with comments. The fallback is now removed up to the island's start marker instead of up to the first comment.
