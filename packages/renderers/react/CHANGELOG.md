# @astrojs/react-renderer

## 0.1.8

### Patch Changes

- [`ee58ec5`](https://github.com/withastro/astro/commit/ee58ec5b8c4f2761db367baa0193f1e0be33b31f) Thanks [@astro-author](https://github.com/astro-author)! - Fixes UI framework components without a `client:*` directive altering text that looks like an `<astro-static-slot>` or `<astro-slot>` tag, for example in `<script>` content or in HTML passed with `set:html`. Astro now removes only the slot wrappers that the renderer added around slot content
- Updated dependencies [[`ee58ec5`](https://github.com/withastro/astro/commit/ee58ec5b8c4f2761db367baa0193f1e0be33b31f)]:
  - @astrojs/runtime@0.1.9

## 0.1.7

### Patch Changes

- [`3ce3c5a`](https://github.com/withastro/astro/commit/3ce3c5a7c3a259e1a7e58255b66a85e02c9260cc) Thanks [@astro-author](https://github.com/astro-author)! - Fixes a string passed to a React component as the `children` prop (for example `<Button children={label} />` or a spread object with a `children` key) being rendered as HTML instead of text. It now renders the same as `<Button>{label}</Button>`.
- Updated dependencies [[`08d50a2`](https://github.com/withastro/astro/commit/08d50a29ff9723f6b814a09adb1f26b8a65b158f), [`14f50eb`](https://github.com/withastro/astro/commit/14f50eb120e55244cbcb44abb7b143ef9c60c2e1), [`82a9e9d`](https://github.com/withastro/astro/commit/82a9e9d979b00f204cf552dbe732670bca448eae)]:
  - @astrojs/internal-helpers@0.14.2
  - @astrojs/runtime@0.1.8

## 0.1.6

### Patch Changes

- [#19088](https://github.com/withastro/astro/pull/19088) [`8d59253`](https://github.com/withastro/astro/commit/8d59253eb71a69c8d14089de176f878c413b1c93) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes hydrated components that render `null` failing with "Unable to render" when multiple JSX frameworks are used together, even though the renderer's `include`/`exclude` filter matches the component. Errors thrown by such a component now surface directly instead of the generic message.
- Updated dependencies [[`ee3cc0c`](https://github.com/withastro/astro/commit/ee3cc0cabf145e780daa100c0551210f574dddad), [`a2fe33e`](https://github.com/withastro/astro/commit/a2fe33ea970a36739d191a2d16859bb914dbb0ab)]:
  - @astrojs/internal-helpers@0.14.1
  - @astrojs/runtime@0.1.5

## 0.1.5

### Patch Changes

- [#18875](https://github.com/withastro/astro/pull/18875) [`2c3f7c4`](https://github.com/withastro/astro/commit/2c3f7c4c39fa23b4b398b7c3c890ac294ede4422) Thanks [@prkomb](https://github.com/prkomb)! - Fixes a bug where submitting a `useActionState()` form without JavaScript showed the result in every island of the same component on the page, not only in the island whose form was submitted

- [#18911](https://github.com/withastro/astro/pull/18911) [`5597c09`](https://github.com/withastro/astro/commit/5597c09e55427feb0d9c16dfe74752dc920e716f) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes whitespace and top-level text being dropped from children with `experimentalReactChildren`, which caused hydration mismatches in islands
- Updated dependencies [[`5219908`](https://github.com/withastro/astro/commit/5219908e0f09d31097b98c5952d5b341fe091709), [`cf2f22c`](https://github.com/withastro/astro/commit/cf2f22cb764aba6e9b0ee0156cb0c5ee84b4e20f), [`0da841b`](https://github.com/withastro/astro/commit/0da841b3a6b64041001674b3359cba9638bea16f), [`169c2fa`](https://github.com/withastro/astro/commit/169c2fad35545fa9b78b25cc2e4841c0a797b2fb), [`46ac10f`](https://github.com/withastro/astro/commit/46ac10f52e6665e3b9fb9319cc4a96c33b5e2172), [`9c5a4a3`](https://github.com/withastro/astro/commit/9c5a4a39f7e988e69502a08d5d625b8484b1725f), [`f11a768`](https://github.com/withastro/astro/commit/f11a768bf790aff1ea099b579b4321631e7827dd), [`71b907d`](https://github.com/withastro/astro/commit/71b907d9164bae053e1062738cd66b97bcce6a02)]:
  - @astrojs/runtime@0.1.4
  - @astrojs/internal-helpers@0.14.0

## 0.1.4

### Patch Changes

- [#18786](https://github.com/withastro/astro/pull/18786) [`f70283d`](https://github.com/withastro/astro/commit/f70283dc70c05ef862bc3c5d115efd273cab8cd7) Thanks [@prkomb](https://github.com/prkomb)! - Fixes text and attribute values in children being escaped twice with `experimentalReactChildren`

- [#18826](https://github.com/withastro/astro/pull/18826) [`d5af08b`](https://github.com/withastro/astro/commit/d5af08b89ffd1dd0bafe6eb08be8cb7d821a021b) Thanks [@ChrolloKyber](https://github.com/ChrolloKyber)! - Updates homepage URL in `package.json`

- [#18848](https://github.com/withastro/astro/pull/18848) [`3e3e70f`](https://github.com/withastro/astro/commit/3e3e70fbe143f34ae69cf63711c34a7e8c54fb47) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes React 19 `<Suspense>` content being hidden behind its fallback under `security.csp` or without JavaScript, by rendering suspended and large boundaries in place instead of revealing them with inline scripts
- Updated dependencies [[`d5af08b`](https://github.com/withastro/astro/commit/d5af08b89ffd1dd0bafe6eb08be8cb7d821a021b), [`6159064`](https://github.com/withastro/astro/commit/61590642071f39a193b4d03b2b3bf4110f389ff8), [`791d0ad`](https://github.com/withastro/astro/commit/791d0ad39b4f9a69b581730d49340aa1df2f5201), [`db5e3ec`](https://github.com/withastro/astro/commit/db5e3ec560df8bf81fb5a13f01bd7ca23f302107), [`62e631d`](https://github.com/withastro/astro/commit/62e631d9413ba55ee292747e87e7ba2b1d0eb0fc)]:
  - @astrojs/runtime@0.1.3
  - @astrojs/internal-helpers@0.13.3

## 0.1.3

### Patch Changes

- [#18713](https://github.com/withastro/astro/pull/18713) [`59052e7`](https://github.com/withastro/astro/commit/59052e72668578a341a2c412769ead56d570fbe5) Thanks [@delucis](https://github.com/delucis)! - Unpins `@astrojs/*` dependencies to allow versions matching the `^` range to be installed

## 0.1.2

### Patch Changes

- Updated dependencies [[`e9916e1`](https://github.com/withastro/astro/commit/e9916e1bff5f3e740d533a6f504630bd6c528ddf)]:
  - @astrojs/runtime@0.1.1

## 0.1.1

### Patch Changes

- Updated dependencies [[`57137ed`](https://github.com/withastro/astro/commit/57137ed304b8f4220c8ae03606039bd521f1e005)]:
  - @astrojs/internal-helpers@0.13.2

## 0.1.0

### Minor Changes

- [#18612](https://github.com/withastro/astro/pull/18612) [`ff1cf65`](https://github.com/withastro/astro/commit/ff1cf65c7a9d7f7603d371e08bda8dbc4cf106bf) Thanks [@matthewp](https://github.com/matthewp)! - Initial release

### Patch Changes

- Updated dependencies [[`c904827`](https://github.com/withastro/astro/commit/c904827015f4a71e890ac51919adada9c219a3e9), [`5083c65`](https://github.com/withastro/astro/commit/5083c6540cfe47fb9658ce71f424a3a03448ffaf), [`1999c84`](https://github.com/withastro/astro/commit/1999c842f8c9e2cd577207550359941f6a2e5691), [`f98e8a8`](https://github.com/withastro/astro/commit/f98e8a8a90d25d0423763c61badc005c92c282d9), [`f98e8a8`](https://github.com/withastro/astro/commit/f98e8a8a90d25d0423763c61badc005c92c282d9)]:
  - @astrojs/runtime@0.1.0
