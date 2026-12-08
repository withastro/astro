---
'@astrojs/language-server': minor
'astro-vscode': minor
---

Adds an `excludeStyleLanguages` initialization option to the language server, and the `astro.language-server.exclude-style-languages` setting to the VS Code extension. The built-in CSS service does not serve the style languages in this list. The values are `css`, `scss` and `less`. Use it when another language server, for example Some Sass, serves these style blocks. Then the editor does not show each result two times. A change needs a restart.
