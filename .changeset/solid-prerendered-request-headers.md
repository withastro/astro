---
'@astrojs/solid-js-renderer': patch
'astro': patch
---

Fixes a spurious `Astro.request.headers` warning logged once for every prerendered page that renders a Solid island. The renderer scoped each island render to a Solid request event, and Solid's stream renderer reads the request headers to continue an incoming W3C trace; a prerendered route's request is synthetic and warns on any such read. The event now carries a plain copy of that request, which holds the same (empty) headers, so `getRequestEvent()` keeps working and only the internal read is quietened. `SSRResult` gained an `isPrerendered` flag so renderers can tell a real request from a synthetic one.
