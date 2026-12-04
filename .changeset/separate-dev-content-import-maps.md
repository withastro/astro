---
'astro': patch
---

Fixes a bug where running `astro sync` or `astro build` while a dev server is running could overwrite the dev server's content module and asset import maps, causing `UnknownContentCollectionError` when rendering dev-only entries
