---
'astro': minor
---

Sets up the Astro content mapper in Astro's `tsconfig.json` presets

If your `tsconfig.json` extends one of Astro's presets (`astro/tsconfigs/base`, `strict` or `strictest`), the [Astro content mapper](https://github.com/withastro/astro/tree/main/packages/language-tools/ts-content-mapper) is now set up for you. With TypeScript 7.1 or later, it lets TypeScript type-check your `.astro` files, both in your editor and when you run `tsc`. The content mapper comes with `astro`, so there is nothing else to install or configure.

When running `tsc` with TypeScript 7, add the `--runExternalCode` flag so TypeScript can run the content mapper:

```sh
tsc --noEmit --runExternalCode
```

Projects using TypeScript 6 or older are not affected.
