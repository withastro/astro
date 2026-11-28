---
'astro': patch
---

Defers `astro dev` config-file restarts until initial server and content layer startup finishes, preventing startup config edits from interrupting the initial content config load or leaving the dev server without a content layer.
