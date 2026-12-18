---
'astro': patch
---

Fixes `<ClientRouter />` restoring the wrong scroll position on Back after a page script calls `history.pushState()`, in browsers without the Navigation API (Safari before 26.2, Firefox before 147)
