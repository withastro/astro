---
'astro': patch
---

Fixes `getActionContext()` reporting an action name with a trailing slash (e.g. `blog.like/`) to middleware when the slash is ignored to run the action. `action.name` is now always the name of the action that runs.
