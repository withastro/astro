---
'@astrojs/markdoc': patch
---

Fixes plain objects with a `$$mdtype` key, passed as variables to `<Content />`, being rendered as Markdoc tags. These values now render like any other plain object, while `Markdoc.Tag` instances are still rendered as tags.
