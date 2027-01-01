---
'@astrojs/internal-helpers': patch
---

Fixes `fileExtension` and `removeFileExtension` treating a dot in a directory name (for example `/home/user/my.project/src/component`) as a file extension separator, which truncated extensionless paths at that dot.
