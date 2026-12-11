# @astrojs/ts-content-mapper

## 0.2.1

### Patch Changes

- [#18973](https://github.com/withastro/astro/pull/18973) [`5219908`](https://github.com/withastro/astro/commit/5219908e0f09d31097b98c5952d5b341fe091709) Thanks [@matthewp](https://github.com/matthewp)! - Fixes type errors in editor tooling and `astro check` for components that import a value or namespace named `Props`, such as `import Props from './Props.astro'`

- [#18854](https://github.com/withastro/astro/pull/18854) [`7d53c84`](https://github.com/withastro/astro/commit/7d53c84585d4d5e3995277dca430cb49eb13fec8) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes named imports of Astro components (e.g. `import { Footer } from './Footer.astro'`) not being reported as errors when type-checking with `tsc`

## 0.2.0

### Minor Changes

- [#18050](https://github.com/withastro/astro/pull/18050) [`cea7da5`](https://github.com/withastro/astro/commit/cea7da5ba3cf76a1e732eba1281eb0a3f0d1710b) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Adds the initial release of the TypeScript content mapper for Astro files.
