---
'@astrojs/runtime': patch
'astro': patch
'@astrojs/react-renderer': patch
'@astrojs/react': patch
---

Fixes UI framework components without a `client:*` directive altering text that looks like an `<astro-static-slot>` or `<astro-slot>` tag, for example in `<script>` content or in HTML passed with `set:html`. Astro now removes only the slot wrappers that the renderer added around slot content
