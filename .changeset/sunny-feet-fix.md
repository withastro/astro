---
'@astrojs/runtime': patch
'astro': patch
---

Fixes slotted content of UI framework components without a `client:*` directive being altered when it contains text that looks like an `<astro-static-slot>` or `<astro-slot>` tag. Astro now removes only complete slot wrapper tags added by the renderer
