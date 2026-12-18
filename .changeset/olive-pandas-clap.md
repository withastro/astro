---
'@astrojs/language-server': minor
'astro-vscode': minor
---

Uses the Astro content mapper with TypeScript 7 in VS Code

When the TypeScript 7 extension is installed, the Astro extension now hands `.astro` files to it through the [Astro content mapper](https://github.com/withastro/astro/tree/main/packages/language-tools/ts-content-mapper), so TypeScript 7 provides errors, hovers and completions for them. Projects that set up the content mapper, for example through Astro's `tsconfig.json` presets, use their own installed version. If you turn TypeScript 7 or its content mappers off, the Astro extension provides these features again, as before.

Other editors can do the same by passing the `typescriptHandledByContentMapper: true` initialization option to the Astro language server when TypeScript 7 handles `.astro` files through the content mapper.
