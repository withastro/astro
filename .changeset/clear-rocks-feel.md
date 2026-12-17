---
'@astrojs/preact-renderer': patch
'@astrojs/react-renderer': patch
---

Fixes hydrated components that render `null` failing with "Unable to render" when multiple JSX frameworks are used together, even though the renderer's `include`/`exclude` filter matches the component. Errors thrown by such a component now surface directly instead of the generic message.
