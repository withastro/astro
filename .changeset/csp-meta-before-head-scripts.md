---
'@astrojs/runtime': patch
---

Fixes the CSP `<meta>` tag being placed at the end of `<head>` on static and non-streaming SSR pages, where it did not apply to scripts and styles before it. The tag is now placed right after `<meta charset>`, or right after `<head>` when there is no charset declaration, so the policy covers the rest of the document. Head content that relied on running before the policy, such as unhashed `is:inline` scripts, now needs to be hashed or allowed.
