# @astrojs/runtime

## 0.1.9

### Patch Changes

- [`ee58ec5`](https://github.com/withastro/astro/commit/ee58ec5b8c4f2761db367baa0193f1e0be33b31f) Thanks [@astro-author](https://github.com/astro-author)! - Fixes UI framework components without a `client:*` directive altering text that looks like an `<astro-static-slot>` or `<astro-slot>` tag, for example in `<script>` content or in HTML passed with `set:html`. Astro now removes only the slot wrappers that the renderer added around slot content

## 0.1.8

### Patch Changes

- [#19164](https://github.com/withastro/astro/pull/19164) [`14f50eb`](https://github.com/withastro/astro/commit/14f50eb120e55244cbcb44abb7b143ef9c60c2e1) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes `Astro.slots.render()` dropping a component's script when the component appears first inside a `<template>` and again outside it. The script now renders after the instance outside the template too, as it does with `<slot />`.

- [`82a9e9d`](https://github.com/withastro/astro/commit/82a9e9d979b00f204cf552dbe732670bca448eae) Thanks [@astro-author](https://github.com/astro-author)! - Fixes slotted content of UI framework components without a `client:*` directive being altered when it contains text that looks like an `<astro-static-slot>` or `<astro-slot>` tag. Astro now removes only complete slot wrapper tags added by the renderer

## 0.1.7

### Patch Changes

- [`af072f9`](https://github.com/withastro/astro/commit/af072f9db32b01ba55fa051b89000285004140b2) Thanks [@astro-author](https://github.com/astro-author)! - Fixes dynamic attribute values containing a closing tag such as `</noscript>` ending the surrounding `<noscript>` or `<iframe>` element early. Astro now escapes `<` in attribute values, in addition to `&` and `"`

## 0.1.6

### Patch Changes

- [`5a39e2d`](https://github.com/withastro/astro/commit/5a39e2d69580b066fa3f61272efa07a2f11d3542) Thanks [@astro-author](https://github.com/astro-author)! - Fixes `<astro-island>` attributes such as `component-export` and `component-url` not being HTML-escaped when rendering hydrated framework components

- [`b53b9a3`](https://github.com/withastro/astro/commit/b53b9a3b56bd19f0021fa2e858a20f2d3c55370a) Thanks [@astro-author](https://github.com/astro-author)! - Fixes plain objects with an `astro:jsx` property (for example, data from `JSON.parse()`) being rendered as HTML elements instead of as text in templates, JSX, and MDX

## 0.1.5

### Patch Changes

- [#19110](https://github.com/withastro/astro/pull/19110) [`a2fe33e`](https://github.com/withastro/astro/commit/a2fe33ea970a36739d191a2d16859bb914dbb0ab) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes `set:html` escaping objects that have a string representation. These objects render as raw HTML again, using their string form

## 0.1.4

### Patch Changes

- [#18973](https://github.com/withastro/astro/pull/18973) [`5219908`](https://github.com/withastro/astro/commit/5219908e0f09d31097b98c5952d5b341fe091709) Thanks [@matthewp](https://github.com/matthewp)! - Updates the Astro compiler to `0.6.0`, which fixes a crash (`SIGILL`) when loading the compiler on x64 Linux CPUs without AVX2 or BMI2 support. [Changelog](https://github.com/withastro/compiler-rs/releases/tag/%40astrojs%2Fcompiler-rs%400.6.0)

- [#18550](https://github.com/withastro/astro/pull/18550) [`cf2f22c`](https://github.com/withastro/astro/commit/cf2f22cb764aba6e9b0ee0156cb0c5ee84b4e20f) Thanks [@BiscuiTech](https://github.com/BiscuiTech)! - Adds a `serverIslands.routePrefix` config option to customize the path prefix of server island requests.
  
  By default, Astro serves server island to a URL starting with `/_server-islands/`. This means that multiple applications sharing the same domain all use this prefix. When your server or hosting platform routes requests to each application based on its path, it cannot determine which application a server island request belongs to.
  
  You can now define a unique prefix for each application to route its server island requests. The value must begin and end with `/`. When you configure a `base` path, Astro appends it before this prefix.
  
  The following example loads the server islands of an app from URLs starting with `/app1/_internal-islands/`:
  
  ```js
  // astro.config.mjs
  import { defineConfig } from 'astro/config';
  
  export default defineConfig({
    serverIslands: {
      routePrefix: '/app1/_internal-islands/',
    },
  });
  ```

- [#18923](https://github.com/withastro/astro/pull/18923) [`0da841b`](https://github.com/withastro/astro/commit/0da841b3a6b64041001674b3359cba9638bea16f) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes framework islands in MDX that could run before their renderer's hydration script, for example a Solid island using `lazy()` throwing `_$HY is not defined`

- [#18323](https://github.com/withastro/astro/pull/18323) [`169c2fa`](https://github.com/withastro/astro/commit/169c2fad35545fa9b78b25cc2e4841c0a797b2fb) Thanks [@florian-lefebvre](https://github.com/florian-lefebvre)! - Adds support for moving server build output to another directory or machine without rebuilding.
  
  The server code generated by `astro build` no longer contains absolute paths from the build
  machine. You can build in one place and run the output in another, such as building in CI and
  deploying the resulting `dist/` directory to a server, building on Windows and deploying on Linux,
  or restoring cached build output across CI runs.
  
  Keep `node_modules/` next to `dist/` when you deploy the build output. The `file` property of
  imported Astro, Markdown, and MDX files, such as `AstroInstance.file` and `MarkdownInstance.file`,
  still contains the absolute path from the build machine.

- [#18971](https://github.com/withastro/astro/pull/18971) [`46ac10f`](https://github.com/withastro/astro/commit/46ac10f52e6665e3b9fb9319cc4a96c33b5e2172) Thanks [@ematipico](https://github.com/ematipico)! - Improves server rendering performance for pages that render many `.astro` components

- [#18919](https://github.com/withastro/astro/pull/18919) [`71b907d`](https://github.com/withastro/astro/commit/71b907d9164bae053e1062738cd66b97bcce6a02) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes `security.csp` sending a `content-security-policy` header in `astro dev` when the adapter uses `staticHeaders`, which blocked styles and scripts injected by the dev server

## 0.1.3

### Patch Changes

- [#18826](https://github.com/withastro/astro/pull/18826) [`d5af08b`](https://github.com/withastro/astro/commit/d5af08b89ffd1dd0bafe6eb08be8cb7d821a021b) Thanks [@ChrolloKyber](https://github.com/ChrolloKyber)! - Updates homepage URL in `package.json`

- [`6159064`](https://github.com/withastro/astro/commit/61590642071f39a193b4d03b2b3bf4110f389ff8) Thanks [@matthewp](https://github.com/matthewp)! - Fixes HTML escaping of non-string values in template expressions and JSX/MDX. Objects that stringify to text, such as an `Error` or a boxed `String`, are now escaped instead of being rendered as raw HTML

- [#18823](https://github.com/withastro/astro/pull/18823) [`791d0ad`](https://github.com/withastro/astro/commit/791d0ad39b4f9a69b581730d49340aa1df2f5201) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes a `moveBefore` `TypeError` and an empty island after client-side navigation when a `transition:persist` framework component renders the persist attribute on its own root element

- [#18776](https://github.com/withastro/astro/pull/18776) [`db5e3ec`](https://github.com/withastro/astro/commit/db5e3ec560df8bf81fb5a13f01bd7ca23f302107) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes an unclear `Cannot find package 'esbuild'` build failure when `vite.build.cssMinify` or `vite.build.minify` is set to `'esbuild'`. Astro now reports that `esbuild` must be installed in your project to use these options.

## 0.1.2

### Patch Changes

- [#18733](https://github.com/withastro/astro/pull/18733) [`c6ab3c5`](https://github.com/withastro/astro/commit/c6ab3c583a98dc2033cfa41085546f88979cbf7f) Thanks [@Marve10s](https://github.com/Marve10s)! - Fixes hydration of framework components receiving sparse array props by serializing holes as undefined

## 0.1.1

### Patch Changes

- [#18629](https://github.com/withastro/astro/pull/18629) [`e9916e1`](https://github.com/withastro/astro/commit/e9916e1bff5f3e740d533a6f504630bd6c528ddf) Thanks [@decrek](https://github.com/decrek)! - Fixes spreading an object onto an element with scoped styles changing that object. When the same object was spread on every render, for example a constant imported from another module, its `class` grew with every request.

## 0.1.0

### Minor Changes

- [#18610](https://github.com/withastro/astro/pull/18610) [`5083c65`](https://github.com/withastro/astro/commit/5083c6540cfe47fb9658ce71f424a3a03448ffaf) Thanks [@matthewp](https://github.com/matthewp)! - Initial release

- [#18611](https://github.com/withastro/astro/pull/18611) [`f98e8a8`](https://github.com/withastro/astro/commit/f98e8a8a90d25d0423763c61badc005c92c282d9) Thanks [@matthewp](https://github.com/matthewp)! - Adds standalone rendering: `astro()` compiles `.astro` files in a plain Vite project, and `renderToString()` / `renderToResponse()` from `@astrojs/runtime` render a component tree with its stylesheets, scripts and framework islands in dev and in builds

- [#18611](https://github.com/withastro/astro/pull/18611) [`f98e8a8`](https://github.com/withastro/astro/commit/f98e8a8a90d25d0423763c61badc005c92c282d9) Thanks [@matthewp](https://github.com/matthewp)! - Adds declarative renderer fields: an `AstroRenderer` can carry `options` (passed to its server entrypoint as `this.options`), `optimizeDeps`, `dedupe`, `noExternal` (a list, or a function of the project root for lists found by crawling dependencies), a dev-only `devHeadScript` and an `appEntrypoint` that its entrypoints import, which `astro()` applies, so a renderer is plain data next to the framework's own Vite plugin

### Patch Changes

- [#18630](https://github.com/withastro/astro/pull/18630) [`c904827`](https://github.com/withastro/astro/commit/c904827015f4a71e890ac51919adada9c219a3e9) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes bundled scripts and hydrated islands being blocked when `security.csp.scriptDirective.strictDynamic` is enabled. Astro now adds the hash of every bundled script to `script-src` and renders an import map with their `integrity` in the `<head>`.

- [#18688](https://github.com/withastro/astro/pull/18688) [`1999c84`](https://github.com/withastro/astro/commit/1999c842f8c9e2cd577207550359941f6a2e5691) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes errors thrown after a page has started streaming bypassing the configured `logger`. They are now reported once through it, as one `error` record, in both production and `astro dev`
