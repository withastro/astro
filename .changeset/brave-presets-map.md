---
'astro': minor
---

Adds TypeScript 7 support for `.astro` files to Astro's `tsconfig.json` presets

If your `tsconfig.json` extends one of Astro's presets (`astro/tsconfigs/base`, `strict` or `strictest`) and you use TypeScript 7.1 or later, TypeScript now type-checks your `.astro` files, both in your editor and when you run `tsc`. There is nothing else to install or configure.

When running `tsc` with TypeScript 7, add the `--runExternalCode` flag so TypeScript can load Astro's support for `.astro` files:

```sh
tsc --noEmit --runExternalCode
```

Projects using TypeScript 6 or older are not affected.
