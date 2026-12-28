---
'astro': patch
---

Fixes `<ClientRouter />` doing a full page load when a link is clicked on content rendered in a shadow root other than the link's own, such as a custom element inside an `<a>` or content slotted into a custom element link
