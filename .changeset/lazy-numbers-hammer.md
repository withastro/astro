---
'@astrojs/markdoc': patch
---

Fixes boolean HTML attributes written with their own name as the value, such as `disabled="disabled"` or `multiple="multiple"`, being dropped in Markdoc content when `allowHTML` is enabled.
