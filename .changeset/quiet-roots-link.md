---
'astro': patch
---

Fixes pages being built without their CSS when the project root is a symlink or a Windows junction, or is typed with a different casing than the folder on disk on Windows and macOS
