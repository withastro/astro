---
'@astrojs/language-server': minor
'astro-vscode': minor
---

Adds support for TypeScript 7 in VS Code

When the TypeScript 7 extension is installed, it now provides errors, hovers and completions for `.astro` files. If you turn TypeScript 7 off, the Astro extension provides them again, as before.

Other editors can do the same by passing the `typescriptHandledByContentMapper: true` initialization option to the Astro language server when TypeScript 7 handles `.astro` files.
