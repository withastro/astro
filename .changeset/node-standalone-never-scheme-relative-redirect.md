---
'@astrojs/node': patch
---

Fixes the `trailingSlash: 'never'` redirect for request paths that begin with `//` or a backslash. The standalone static handler no longer echoes those paths back into the `Location` header of a `301` response, which browsers would resolve as a scheme-relative URL pointing to an external host. The `trailingSlash: 'always'` branch already had a guard against these paths; the `'never'` branch now has one too, scoped to scheme-relative paths only: directories under internal prefixes such as `/.well-known` keep their trailing-slash redirect.
