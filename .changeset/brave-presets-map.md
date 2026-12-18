---
'astro': minor
---

Enables TypeScript 7's content mapper in Astro's `tsconfig.json` presets (`astro/tsconfigs/base`, `strict` and `strictest`), so TypeScript 7.1+ can type-check `.astro` files directly. Editors using TypeScript 7 now report errors, hovers and completions in `.astro` files for projects that extend a preset. The mapper, `@astrojs/ts-content-mapper`, is installed with `astro`, so there is nothing else to add to your project. Older versions of TypeScript ignore the new setting, and `astro check` with TypeScript 6 or older works as before.

Because content mappers run code from `node_modules`, TypeScript 7 refuses to run them from the command line without an explicit opt-in. If you run `tsc` with TypeScript 7 on your project, add the `--runExternalCode` flag:

```sh
tsc --noEmit --runExternalCode
```

Without the flag, `tsc` fails with `error TS18068: Content mappers require the '--runExternalCode' command line flag to be enabled.`
