---
'@astrojs/react-renderer': patch
---

Fixes `security.csp` blocking the inline script React 19 adds after a form with a function `action` or `formAction`, so a form submitted before the island hydrates is no longer lost
