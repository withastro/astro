---
'@astrojs/language-server': patch
'@astrojs/ts-content-mapper': patch
'@astrojs/ts-plugin': patch
'astro-vscode': patch
---

Fixes type errors in editor tooling and `astro check` for components that import a value or namespace named `Props`, such as `import Props from './Props.astro'`
