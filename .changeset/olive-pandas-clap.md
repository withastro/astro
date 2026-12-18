---
'@astrojs/language-server': minor
'astro-vscode': minor
---

Adds support for TypeScript 7.1 content mappers in VS Code. When the TypeScript 7 extension is installed and running with content mappers enabled, the Astro extension registers `@astrojs/ts-content-mapper` with it so TypeScript provides diagnostics, completions and hovers for `.astro` files. The Astro language server then stops providing its own TypeScript features for them, and resumes when TypeScript 7 or its content mappers are turned off.

Editors other than VS Code can opt into the same behavior by setting the new `typescriptHandledByContentMapper` initialization option to `true` when TypeScript handles `.astro` files.
