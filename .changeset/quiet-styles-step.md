---
'@astrojs/language-server': minor
'astro-vscode': minor
---

Adds the `astro.language-server.exclude-style-languages` setting. The built-in CSS service does not serve the style languages in this list. The values are `css`, `scss` and `less`. Use it when another language server, for example Some Sass, serves these style blocks. Then the editor does not show each result two times. A change applies to the next request without a restart.
