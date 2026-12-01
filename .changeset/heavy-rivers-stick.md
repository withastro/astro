---
'astro': patch
---

Fixes a bug where an action name that was percent-encoded more than once could reach a different action than the name reported by `getActionContext()`. Action requests are now only accepted when the name uses the same encoding Astro's client produces, so middleware that checks `action.name` always sees the action that runs
