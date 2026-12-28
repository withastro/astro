---
'astro': patch
---

Fixes `<ClientRouter />` doing a full page load when a link is clicked on an element that renders its content in a shadow root, such as `<a href="/page"><x-label>text</x-label></a>`
