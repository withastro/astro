# astro-vscode

## 2.17.7

### Patch Changes

- [#19005](https://github.com/withastro/astro/pull/19005) [`b2e06b6`](https://github.com/withastro/astro/commit/b2e06b6243cfe5c057f0d008df26ecff10b10477) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Re-publishes the extension using Trusted Publishing

## 2.17.6

### Patch Changes

- [#18973](https://github.com/withastro/astro/pull/18973) [`5219908`](https://github.com/withastro/astro/commit/5219908e0f09d31097b98c5952d5b341fe091709) Thanks [@matthewp](https://github.com/matthewp)! - Fixes type errors in editor tooling and `astro check` for components that import a value or namespace named `Props`, such as `import Props from './Props.astro'`

- [#18854](https://github.com/withastro/astro/pull/18854) [`7d53c84`](https://github.com/withastro/astro/commit/7d53c84585d4d5e3995277dca430cb49eb13fec8) Thanks [@astro-factory](https://github.com/apps/astro-factory)! - Fixes named imports of Astro components (e.g. `import { Footer } from './Footer.astro'`) not being reported as errors in the editor and by `astro check`

## 2.17.5

### Patch Changes

- [#18757](https://github.com/withastro/astro/pull/18757) [`3ac5ad3`](https://github.com/withastro/astro/commit/3ac5ad3ae05ddc461bcc7748f0c55fd6da056652) Thanks [@matthewp](https://github.com/matthewp)! - Fixes formatting `.astro` files failing with `Cannot find native binding` on Windows, macOS, and ARM or Alpine Linux

## 2.17.4

### Patch Changes

- [#18692](https://github.com/withastro/astro/pull/18692) [`ad77e9e`](https://github.com/withastro/astro/commit/ad77e9e085c3caf67089feb3d9ee0f4794e56fdb) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Republishes the extension to the VS Code Marketplace and Open VSX, which were missed in the previous release

## 2.17.3

### Patch Changes

- [#18649](https://github.com/withastro/astro/pull/18649) [`39ede5f`](https://github.com/withastro/astro/commit/39ede5f061297fdda7af945aa8e576f625ab5152) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Publishes the Astro VS Code extension with the fix for `source.organizeImports` only organizing imports in one region of `.astro` files that have both frontmatter and `<script>` tags

## 2.17.2

### Patch Changes

- [#18263](https://github.com/withastro/astro/pull/18263) [`882dd98`](https://github.com/withastro/astro/commit/882dd98cd9f11c4e7bd0b812d37f865dfca75d3d) Thanks [@florian-lefebvre](https://github.com/florian-lefebvre)! - Refactors internal bundling and code transforms to use Vite's Oxc-based `transformWithOxc` and Rolldown instead of esbuild. These packages no longer depend on esbuild directly.

## 2.17.1

### Patch Changes

- [#18187](https://github.com/withastro/astro/pull/18187) [`8f5e7b5`](https://github.com/withastro/astro/commit/8f5e7b5071d4b5e7af2b207ff3fe27e1b22d3329) Thanks [@renovate](https://github.com/apps/renovate)! - Updates `prettier-plugin-astro` to 1.1.0

## 2.17.0

### Minor Changes

- [#17676](https://github.com/withastro/astro/pull/17676) [`49d4294`](https://github.com/withastro/astro/commit/49d429480c7399bcebcb3b24fd37893403cfbf1b) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Improves type checking and editor support for `.astro` files.
  
  The language server now uses our all-new Biome powered `astro2tsx` implementation. This new version has much better support for incomplete syntax, generic types and various edge cases.
  
  In the vast majority of cases, no changes should be required to your code, and any change should be the result of more accurate types or behavior.

### Patch Changes

- [#17916](https://github.com/withastro/astro/pull/17916) [`8eaa4f2`](https://github.com/withastro/astro/commit/8eaa4f21e001293f15957daebc3b2486a5aa681d) Thanks [@matthewp](https://github.com/matthewp)! - Fixes organize imports across frontmatter and multiple script tags

- [#17542](https://github.com/withastro/astro/pull/17542) [`fae64dd`](https://github.com/withastro/astro/commit/fae64ddfc344e2fbe4d1610465c75bbe0604ba77) Thanks [@IAmYhvr](https://github.com/IAmYhvr)! - Fixes the AstroComponent suffix not being removed from Svelte and Vue imports in `.astro` files.

## 2.16.20

### Patch Changes

- [#17792](https://github.com/withastro/astro/pull/17792) [`6a46994`](https://github.com/withastro/astro/commit/6a469946a844651fd726ebf9231a519d58ad9189) Thanks [@matthewp](https://github.com/matthewp)! - Fixes syntax highlighting for multiline `<script>` and `<style>` tags with a `lang` or `type` attribute

## 2.16.19

### Patch Changes

- [#17791](https://github.com/withastro/astro/pull/17791) [`426eaa1`](https://github.com/withastro/astro/commit/426eaa17530f27f65a366e7f19a86279178bbc92) Thanks [@matthewp](https://github.com/matthewp)! - Fixes missing Vue template auto-import completions when the Astro extension loads first

## 2.16.18

### Patch Changes

- [#17474](https://github.com/withastro/astro/pull/17474) [`c895b12`](https://github.com/withastro/astro/commit/c895b12b99a73f5a9f98d6699452d12c138f8a18) Thanks [@nicksnyder](https://github.com/nicksnyder)! - Updates dependency `js-yaml` to v4.3.0

## 2.16.17

### Patch Changes

- [#17254](https://github.com/withastro/astro/pull/17254) [`2cffae1`](https://github.com/withastro/astro/commit/2cffae14fcdd4fca649eae1a9d82a1863c8991bd) Thanks [@astrobot-houston](https://github.com/astrobot-houston)! - Fixes syntax highlighting breaking when using CSS `@property` at-rules inside `<style>` blocks. The `</style>` closing tag and all subsequent blocks are now correctly recognized regardless of CSS content.

## 2.16.16

### Patch Changes

- [#16719](https://github.com/withastro/astro/pull/16719) [`2b1df12`](https://github.com/withastro/astro/commit/2b1df120f14ae44ade0cfcc8c6bf17071061cd28) Thanks [@alexisintech](https://github.com/alexisintech)! - fix MDX syntax highlighting for indented astro codeblocks

## 2.16.15

### Patch Changes

- [#16716](https://github.com/withastro/astro/pull/16716) [`04fdbb2`](https://github.com/withastro/astro/commit/04fdbb29978d5a00acfb956538e54256ae24b486) Thanks [@delucis](https://github.com/delucis)! - Drops support for versions of VS Code below 1.101.0 [May 2025]

## 2.16.14

### Patch Changes

- [#16069](https://github.com/withastro/astro/pull/16069) [`c9a5807`](https://github.com/withastro/astro/commit/c9a58073a340959f081b66d2ff50c1f2445b6b05) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Updates the minimum supported version of VS Code to 1.92.0 (July 2024)

## 2.16.13

### Patch Changes

- [#15943](https://github.com/withastro/astro/pull/15943) [`1a627e2`](https://github.com/withastro/astro/commit/1a627e25267f8525e11237a1422c228f1bfc2ef1) Thanks [@alexanderdombroski](https://github.com/alexanderdombroski)! - Improves astro file templates to be scoped to `.astro` file extensions

- [#15927](https://github.com/withastro/astro/pull/15927) [`421e8de`](https://github.com/withastro/astro/commit/421e8de6e9e13ca45864c2d3deed7e98e3ee6138) Thanks [@FelmonFekadu](https://github.com/FelmonFekadu)! - Fixes completions sometimes not working inside the `href` attribute

- [#15602](https://github.com/withastro/astro/pull/15602) [`7832dfe`](https://github.com/withastro/astro/commit/7832dfef25dffe55a9dcb1913d03375ecac9ad42) Thanks [@0xRozier](https://github.com/0xRozier)! - Fix syntax highlighting for script and style tags inside expressions (e.g. ternaries and logical operators)

## 2.16.12

### Patch Changes

- [#15895](https://github.com/withastro/astro/pull/15895) [`7b4b254`](https://github.com/withastro/astro/commit/7b4b2549437eb099c5e96025dcf8d24ea56f30d0) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Updates Volar services to 0.0.70. This updates notably mean that the transitive dependency yaml-language-server no longer depends on a vulnerable version of lodash, causing warnings to show when installing the language server.

## 2.16.11

### Patch Changes

- [#15825](https://github.com/withastro/astro/pull/15825) [`2cfe935`](https://github.com/withastro/astro/commit/2cfe935db452fce91553784157e31c26bb3b2a05) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Fixes failed publish for 2.16.11.

## 2.16.10

### Patch Changes

- [#15823](https://github.com/withastro/astro/pull/15823) [`29e03fa`](https://github.com/withastro/astro/commit/29e03faa9a542556d0cf996ce770c5ea7815ce3b) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Fixes broken publishing

## 2.16.9

### Patch Changes

- [#15125](https://github.com/withastro/astro/pull/15125) [`6feb0d7`](https://github.com/withastro/astro/commit/6feb0d7bec1e333eb795ae0fc51516182a73eb2b) Thanks [@florian-lefebvre](https://github.com/florian-lefebvre)! - Fix "Find All References" and other TypeScript features by ensuring the plugin bundle is correctly included

- [#15125](https://github.com/withastro/astro/pull/15125) [`6feb0d7`](https://github.com/withastro/astro/commit/6feb0d7bec1e333eb795ae0fc51516182a73eb2b) Thanks [@florian-lefebvre](https://github.com/florian-lefebvre)! - Fixes syntax highlighting sometimes not working when the frontmatter or script tags ended with certain TypeScript constructs

- [#15496](https://github.com/withastro/astro/pull/15496) [`eb7cdda`](https://github.com/withastro/astro/commit/eb7cdda6837a8b28e279f668d0fe2a06f02f6990) Thanks [@matthewp](https://github.com/matthewp)! - Fix syntax highlighting for lowercase component tags that start with "style" or "script".

## 2.16.9-beta.0

### Patch Changes

- [#15496](https://github.com/withastro/astro/pull/15496) [`eb7cdda`](https://github.com/withastro/astro/commit/eb7cdda6837a8b28e279f668d0fe2a06f02f6990) Thanks [@matthewp](https://github.com/matthewp)! - Fix syntax highlighting for lowercase component tags that start with "style" or "script".

## 2.16.9-beta.0

### Patch Changes

- [#15125](https://github.com/withastro/astro/pull/15125) [`6feb0d7`](https://github.com/withastro/astro/commit/6feb0d7bec1e333eb795ae0fc51516182a73eb2b) Thanks [@florian-lefebvre](https://github.com/florian-lefebvre)! - Fix "Find All References" and other TypeScript features by ensuring the plugin bundle is correctly included

- [#15125](https://github.com/withastro/astro/pull/15125) [`6feb0d7`](https://github.com/withastro/astro/commit/6feb0d7bec1e333eb795ae0fc51516182a73eb2b) Thanks [@florian-lefebvre](https://github.com/florian-lefebvre)! - Fixes syntax highlighting sometimes not working when the frontmatter or script tags ended with certain TypeScript constructs

## 2.16.8

### Patch Changes

- [#15156](https://github.com/withastro/astro/pull/15156) [`9cc2c71`](https://github.com/withastro/astro/commit/9cc2c71a601c04415f13b3ac62c361ef2c40b63d) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Fixes TypeScript plugin not working

## 2.16.7

### Patch Changes

- [#15131](https://github.com/withastro/astro/pull/15131) [`d40ff7d`](https://github.com/withastro/astro/commit/d40ff7d8570f30c82402d8e2b01d4da890e3e771) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Fixes extension asking for the wrong version of VS Code

## 2.16.6

### Patch Changes

- [#15083](https://github.com/withastro/astro/pull/15083) [`241bb31`](https://github.com/withastro/astro/commit/241bb31d4d91cb41f984b0e46cd43d13a622414a) Thanks [@fkatsuhiro](https://github.com/fkatsuhiro)! - Fix "Find All References" and other TypeScript features by ensuring the plugin bundle is correctly included

- [#15109](https://github.com/withastro/astro/pull/15109) [`e062101`](https://github.com/withastro/astro/commit/e062101b3c7ca14502a53c65ee7a85070faa1e9f) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Fixes syntax highlighting sometimes not working when the frontmatter or script tags ended with certain TypeScript constructs

## 2.16.5

### Patch Changes

- [#14988](https://github.com/withastro/astro/pull/14988) [`a3a20d8`](https://github.com/withastro/astro/commit/a3a20d8c9783de10de64d2f15dacdd5afc97a5ad) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Retries failed deploy

## 2.16.4

### Patch Changes

- [#14916](https://github.com/withastro/astro/pull/14916) [`f00aa2b`](https://github.com/withastro/astro/commit/f00aa2bf164cdf0b281a6889b47e32afdfcdad69) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Retry failed publish (again)

## 2.16.3

### Patch Changes

- [#14911](https://github.com/withastro/astro/pull/14911) [`fcdf52f`](https://github.com/withastro/astro/commit/fcdf52fe0ec871f42bb9883d43fac67452405eca) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Retry failed publish

## 2.16.2

### Patch Changes

- [#14909](https://github.com/withastro/astro/pull/14909) [`629d86b`](https://github.com/withastro/astro/commit/629d86b8279ea27c3a56843fd772c3fe11b27983) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Fixes borked publish

## 2.16.1

### Patch Changes

- [#14740](https://github.com/withastro/astro/pull/14740) [`abfed97`](https://github.com/withastro/astro/commit/abfed97d45ab04c625d6463f9be1e5b1d23c3573) Thanks [@ArmandPhilippot](https://github.com/ArmandPhilippot)! - Fixes link targets in documentation following repository relocation.

- [#14710](https://github.com/withastro/astro/pull/14710) [`c6903cd`](https://github.com/withastro/astro/commit/c6903cd6ce20e17d6604ea3412bd66ea8387d079) Thanks [@RomanHauksson](https://github.com/RomanHauksson)! - Fixes the displayed description for the Content-intellisense setting to refer to the correct configuration file option

## 2.16.0

### Minor Changes

- [#14584](https://github.com/withastro/astro/pull/14584) [`3c7ab17`](https://github.com/withastro/astro/commit/3c7ab178da26d095777495bcee94b468937936a3) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Adds a new setting for disabling the Auto Import Cache. The cache can cause an issue where new files are not able to be automatically imported using autocomplete in certain cases. Check https://github.com/withastro/astro/issues/14642 for more details.

## 2.15.5

### Patch Changes

- 2cbd3f6: Updates the autocomplete options for `export const prerender=` to remove `import.meta.env`, as this option was removed in Astro 4.14
- 6dfd814: Updated internal Volar version. This update should improve compatibility with newer versions of TypeScript and fix minor issues.

## 2.15.4

### Patch Changes

- 128cf11: Improves performance when using TS 5.6. Performance is still degraded compared to 5.5, but should at least be usable.

## 2.15.3

### Patch Changes

- 8673fa5: Fixes certain cases where content schemas would not be reloaded properly when they were updated

## 2.15.2

### Patch Changes

- 43f66cd: Fixes publishing on OpenVSX. For full changelogs between 2.11.0 and this version, please see [CHANGELOG.md](https://github.com/withastro/astro/blob/main/packages/language-tools/vscode/CHANGELOG.md) in the repository.

## 2.15.1

### Patch Changes

- 40ebf98: Fixes publish

## 2.15.0

### Minor Changes

- 3a836de: Allow disabling the handling of updating imports when files are renamed. This is now disabled by default in VS Code, as the Astro TypeScript plugin will handle it correctly.

### Patch Changes

- 5a44072: Fixes formatting not working by default in certain circumstances

## 2.14.2

### Patch Changes

- 572e9cb: Fix Astro codeblock syntax highlighting for MDX files
- af5bbc5: Fixes content intellisense not working inside Markdoc files using the `markdoc` language identifier

## 2.14.1

### Patch Changes

- 28dfebe: Updates to the stable version of Volar 2.4.0

## 2.14.0

### Minor Changes

- d624646: Adds support for Content Collection Intellisense

## 2.13.4

### Patch Changes

- e5732ff: Updates internal dependencies

## 2.13.3

### Patch Changes

- 5186329: Update internal dependencies

## 2.13.2

### Patch Changes

- e8e18a8: Fixes an issue where errors inside script and style tags could be offset by a few characters when multi bytes characters were present in the file

## 2.13.1

### Patch Changes

- cc94bef: Revert a change to top-level returns that could prevent the return types of functions from being correct in certain cases

## 2.13.0

### Minor Changes

- b65d6b4: Adds support for SCSS and LESS intellisense inside style tags

### Patch Changes

- 3a60f00: Fixes code lens on `Astro.glob` not working as expected

## 2.12.8

### Patch Changes

- 7733a56: Revert changes to Emmet completions, it was generating the wrong completions in certain cases

## 2.12.7

### Patch Changes

- 0a46801: Fixes a regression where errors could wrongly show (or not show) inside scripts and style tags
- 72f61e1: Fixes Emmet completions sometimes showing in places they shouldn't

## 2.12.6

### Patch Changes

- adc8d53: Try to publish again

## 2.12.5

### Patch Changes

- 91e77e1: Try publishing - a fourth time

## 2.12.4

### Patch Changes

- de10bb2: Try publishing - a third time

## 2.12.3

### Patch Changes

- a360c7e: Second attempt at publishing

## 2.12.2

### Patch Changes

- 7938491: Fixes publishing

## 2.12.1

### Patch Changes

- 708167e: Fixes script and style tags being wrongfully included in the generated TSX

## 2.12.0

### Minor Changes

- d993c0d: Improves the handling of script and style tags. This release fixes numerous issues where the presence of those tags could break intellisense in certain parts of the file.

### Patch Changes

- aae45af: Updates `prettier-plugin-astro` to 0.14.1

## 2.11.0

### Minor Changes

- b8a6af3: Upgrades to the latest version of Volar, the underlying framework powering the Astro language server. This update should fix some of the recent issues regarding intellisense inside script tags.

### Patch Changes

- 829093f: Add syntax highlighting for `astro` tagged code block inside MDX files.

## 2.10.2

### Patch Changes

- a8d8804: Second attempt at fixing publishing for OpenVSX

## 2.10.1

### Patch Changes

- 5f4541d: Fixes broken release on OpenVSX

## 2.10.0

### Minor Changes

- c8af6db: Upgrades the language server to use the latest version of Volar. This changes should have no negative impacts on the experience.

## 2.9.1

### Patch Changes

- a401068: Fixes certain code actions corrupting Vue and Svelte files in specific situations

## 2.9.0

### Minor Changes

- 65d3425: Upgrades the language server to use Volar 2.2. This changes should have no negative impacts on the experience.

## 2.8.6

### Patch Changes

- 85a47b3: Fixes commenting shortcut not using the proper comments inside expressions in certain cases

## 2.8.5

### Patch Changes

- 8e55c37: Fixes attributes for HTML events (onload, onclick etc) using the wrong highlighting for interpolated attributes

## 2.8.4

### Patch Changes

- 9ca368b: Update to the latest version of Volar. This release should fix some of the caching issues that has crept up recently
- d57daad: Fix notification about Prettier being missing appearing on every format
- b166787: Fixes auto imports through completions and code actions inside script tags sometimes not updating the text correctly
- eb49fb2: Fixes completions for Astro-specific attributes not working in certain contexts

## 2.8.3

### Patch Changes

- c1fa115: Fixes `.prettierignore` and `.editorconfig` not working correctly. This update also improves the error logging around Prettier, the LSP will now warn when it failed to load the Prettier config.

## 2.8.2

### Patch Changes

- 79b7968: Fixes Organize Imports not working correctly
- db49ff7: Fixes `text.astro` TextMate scope not being applied to top-level text nodes.

## 2.8.1

### Patch Changes

- 15c9455: Fixes HTML Entities (ex: `&lt;`) not being highlighted like they would inside HTML files
- f1447ef: chore: Update `volar-service-prettier`. This is only an internal refactor and there should be no visible changes.

## 2.8.0

### Minor Changes

- 85b42dc: Update to the latest version of Volar. This release fixes a few issues such as missing Prettier crashing the language server in some cases, resolutions not working correctly inside TSX files, and more.

## 2.7.7

### Patch Changes

- 1b68dfb: Improves descriptions for attributes specific to Astro (`is:raw`, `set:html`, etc.)

## 2.7.5

### Patch Changes

- 7c4c1f2: Update Volar services. This update fixes an issue where `typescript.validate` settings wouldn't work in Astro files the same way they would inside TypeScript files
- 1436e6e: Fixes mapping from compiler location to LSP range.

## 2.7.4

### Patch Changes

- 6924c7e: Fixes semantic highlighting not working inside .ts(x) files in certain cases
- 310fbfe: Fix Svelte and Vue integrations not working on Windows in certain cases

## 2.7.3

### Patch Changes

- de58706: Fix imports from certain packages not working correctly in certain cases

## 2.7.1

### Patch Changes

- 7b1ab72: Fix TypeScript not working inside script tags

## 2.7.0

### Minor Changes

- 15a5532: Upgrade to Volar 2.0. No regressions are currently expected, however as this is a fairly consequential backend change, please report any issues you encounter.

  For reference, Volar is the underlying framework that powers the Astro language server, you can think of it as Vite for editor tooling.

## 2.6.3

### Patch Changes

- a97c048: Adds a completion for `transition:persist`

## 2.6.2

### Patch Changes

- 63e2c81: Fix fallback types not being properly included in some contexts such as inside the VS Code extension

## 2.6.1

### Patch Changes

- 5cd3bae: Fix Astro types not working on version of Astro older than 4.0.8 when React types were installed

## 2.6.0

### Minor Changes

- dab6801: Enables more accurate types when using JSX-based frameworks. This internal refactor to Astro's JSX types will be an invisible change for most users, but fixes a number of type checking problems for users of other JSX frameworks.

## 2.5.6

### Patch Changes

- 37434ab: Fixes incorrectly highlighted escaped interpolation in template literal attributes

## 2.5.4

### Patch Changes

- 45d49f5: Fix errors spilling out of inline event attributes in certain cases
- 5013f2e: Fix autoclosing of brackets not working inside tags in certain cases

## 2.5.3

### Patch Changes

- 621320a: Fix language server crashing when encountering malformed files in certain cases
- dc98b0b: Fixes an issue where type checking errors were shown on define:vars scripts when "type=module" attribute was also present.
- 598689a: Improve detection of Astro in complex monorepos

## 2.5.2

### Patch Changes

- bd3d933: Fix formatting sometimes causing the code to become invalid inside inline events (onclick, onload...)
- ee41dce: Add support for TypeScript 5.3
- 19217c4: Automatically flatten inferred unions from `getStaticPaths` into each other so that divergent props don't need to be manually discriminated before destructuring.

## 2.5.1

### Patch Changes

- 89d4613: Show full reason why an editor integration might have failed loading

## 2.5.0

### Minor Changes

- f4402eb: Add intellisense for Astro.self, add auto inferring of props for `getStaticPaths`

## 2.4.1

### Patch Changes

- 0e9861e: Fix errors on JSON script tags
- bae3749: Fix usage of prettier plugins without prettier-plugin-astro

## 2.4.0

### Minor Changes

- 9381e1d: Update dependencies

## 2.3.4

### Patch Changes

- 4046fb8: Fix intellisense not working in nested script and style tags

## 2.3.3

### Patch Changes

- 351f5dd: Fix formatting not respecting Prettier overrides in certain cases

## 2.3.1

### Patch Changes

- 0a34d96: Use editor formatting settings as a fallback when there's no Prettier config
- 4e10283: Fix TSServer crash, for real this time

## 2.3.0

### Minor Changes

- 1bb48f4: Add completions snippets for getStaticPaths, the Props interface and prerender statements

### Patch Changes

- 2ac4220: Update to latest version of the Astro Prettier plugin
- 4b510dd: Fix TSServer crashing in certain situations
- cd0f5d5: Order `astro:*` completions higher than other completions
- 9759fdb: Fix wordpattern syntax in astro-language-configuration.json

## 2.1.4

### Patch Changes

- bb38a76: Fix formatting not working in certain situations

## 2.1.3

### Patch Changes

- 65fca95: Update Volar to latest version. This fixes resolving Astro files from `node_modules` and various other import errors.

## 2.1.2

### Patch Changes

- 2748230: Use configured tsdk
- ab8fd87: Add transition:name and transition:animate attributes

## 2.1.1

### Patch Changes

- 0725820: Attempt new release

## 2.1.0

### Minor Changes

- f9b2aea: The Astro TypeScript plugin is now powered by Volar! Much like our Volar-powered language server, this brings many improvement in stability, performance and in the future, will allow us to add more features to it much more easily than before.

### Patch Changes

- fa15d04: Properly treat script tags with type="module" as their own scope
- 1202c9d: Upgraded dependencies, added support for Prettier 3
- d71c081: Upgraded Volar version
- 6057e81: Significantly reduce the weight of the extension

## 2.0.18

### Patch Changes

- 60e4ce0: Fix packaging error causing TypeScript plugin to not work
- Updated dependencies [60e4ce0]
  - @astrojs/ts-plugin@1.0.10

## 2.0.17

### Patch Changes

- b6a98e0: Better handle when the Astro compiler fails to parse a file
- Updated dependencies [b6a98e0]
  - @astrojs/ts-plugin@1.0.9

## 2.0.16

### Patch Changes

- f72d8d2: Fix auto imports and quick fixes not working in certain situations
- 2b889dc: Update to latest version of Volar
- 170a193: Update dependencies
- Updated dependencies [170a193]
  - @astrojs/ts-plugin@1.0.8

## 2.0.15

### Patch Changes

- 9d1cd4d: Fix crash when a file named 404.astro was present in the project

## 2.0.14

### Patch Changes

- a8e39a9: Fix `astro.trace.server` not working
- 0205f03: Fixed TypeScript error showing when deconstructing from Astro.props a variable with the same name as the normalized file name

## 2.0.13

### Patch Changes

- ab364c5: Fix missing import in `client.ts`

## 2.0.0

### Major Changes

- 0c747db: The Astro VS Code extension and language server are now powered by Volar (https://volarjs.github.io/)! This updates massively improve performance and add numerous features such as selection ranges, document highlights, support for intellisense on inline JavaScript, CodeLens helper for `Astro.glob` and more.

In the background, this update means that we now have to maintain a lot less code ourselves, which means we'll be able to dedicate more time to offering fun, Astro-specific features instead of maintaining core features.

## 2.0.0-next.12

### Patch Changes

- b108370: Fix crash on empty glob pattern

## 2.0.0-next.11

### Patch Changes

- af88980: Fix packaging error

## 2.0.0-next.10

### Patch Changes

- d5e2d51: Fix certain types being wrongly included into projects
- d5e2d51: Added back "Select TypeScript version" command
- d5e2d51: Fix single quotes attributes breaking the syntax highlighting when inline HTML events were used

## 2.0.0-next.9

### Patch Changes

- 8b82179: Remove buggy links and paths completions on certain HTML attributes
- 8b82179: Fix color pickers not showing for inline styles (style attributes)
- 8b82179: Remove completion for certain irrelevant properties
- 8b82179: Fix signature helpers not working
- 8b82179: Fix auto imports and code actions not working under certain circumstances

## 2.0.0-next.8

### Patch Changes

- 5a4e068: Fix completions not appearing for Svelte and Vue components in certain cases
- 5a4e068: Fix Prettier config not being considered when formatting
- 5a4e068: Fix auto-imports and quickfixes sometimes not properly inserting the import

## 2.0.0-next.7

### Patch Changes

- df6cd5a: Fix crash at start

## 2.0.0-next.6

### Patch Changes

- 4038ca5: Attempt to solve crash in packaged version

## 2.0.0-next.5

### Patch Changes

- 77d74d9: Update Astro Prettier Plugin to 0.9.0

## 2.0.0-next.4

### Patch Changes

- f707876: Fix commands not working

## 2.0.0-next.3

### Patch Changes

- 46f321f: Fix packaging error, part 2

## 2.0.0-next.2

### Patch Changes

- fce2944: Fix publishing error

## 2.0.0-next.1

### Patch Changes

- 0cb6b9e: Publish pre-release to marketplace

## 2.0.0-next.0

### Major Changes

- The Astro VS Code extension and language server are now powered by Volar (https://volarjs.github.io/)! This updates massively improve performance and add numerous features such as selection ranges, document highlights, support for intellisense on inline JavaScript, CodeLens helper for `Astro.glob` and more.

In the background, this update means that we now have to maintain a lot less code ourselves, which means we'll be able to dedicate more time to offering fun, Astro-specific features instead of maintaining core features.

### Patch Changes

- Updated dependencies
  - @astrojs/language-server@2.0.0-next.0

## 1.0.8

### Patch Changes

- c6cf1d7: Update Prettier plugin version
- Updated dependencies [c6cf1d7]
  - @astrojs/ts-plugin@1.0.7

## 1.0.7

### Patch Changes

- e54ec6c: Update to prettier-plugin-astro@0.9.0

## 1.0.6

### Patch Changes

- 3fcbc1a: Fix TypeScript plugin crashing at start in certain circumstances
- Updated dependencies [3fcbc1a]
  - @astrojs/ts-plugin@1.0.6

## 1.0.5

### Patch Changes

- ae15420: Fix importing `.astro` files in `.ts` files not working with TypeScript 5.0+
- 841a761: Fix type for `scopeUri` in workspace/configuration request
- 4f7430b: Update `prettier-plugin-astro` to 0.8.1
- Updated dependencies [ae15420]
  - @astrojs/ts-plugin@1.0.5

## 1.0.4

### Patch Changes

- eaefe96: Fix packaging error
- Updated dependencies [eaefe96]
  - @astrojs/ts-plugin@1.0.4

## 1.0.3

### Patch Changes

- 685513b: Improve stability related to converting files to TSX
- Updated dependencies [685513b]
  - @astrojs/ts-plugin@1.0.3

## 1.0.0

### Major Changes

- 39a7669: 1.0! This release includes no new changes by itself, but symbolize the official release of what was previously the pre-release version of the extension. For changelogs, please refer to the changelog from `0.29.0` to now.

### Patch Changes

- Updated dependencies [39a7669]
  - @astrojs/ts-plugin@1.0.0

## 0.29.8

### Patch Changes

- 53ad6ce: Add file template snippets when opening a new file
- 8ff8bdf: Update compiler version to fix Windows mapping issue
- Updated dependencies [8ff8bdf]
  - @astrojs/ts-plugin@0.4.5

## 0.29.7

### Patch Changes

- 4e777bb: Update branded assets

## 0.29.6

### Patch Changes

- edccff6: Support workspace-local language server versions in the Visual Studio Code plugin
- c04adf3: Upgrade compiler version to 1.1.1
- Updated dependencies [c04adf3]
  - @astrojs/ts-plugin@0.4.4

## 0.29.5

### Patch Changes

- 59bfc7b: Fixed Astro commands showing even outside Astro files
- Updated dependencies [6b81412]
  - @astrojs/ts-plugin@0.4.3

## 0.29.4

### Patch Changes

- ad08f8e: Fix completions of strings not showing in certain cases
- 94a9b61: Add proper support for renaming symbols inside Astro (.astro) files
- ad08f8e: Add support for breakpoints
- Updated dependencies [94a9b61]
  - @astrojs/ts-plugin@0.4.2

## 0.29.3

### Patch Changes

- d8ba449: Fix Prettier plugins not being loaded when formatting

## 0.29.1

### Patch Changes

- 985515d: Update `@astrojs/compiler`, fixing a few bugs
- Updated dependencies [985515d]
  - @astrojs/ts-plugin@0.4.1

## 0.29.0

### Minor Changes

- c8cdef9: Improved support for `.astro` imports inside JavaScript/TypeScript files:
  - Added support for finding file references inside Astro files
  - Added support for path completions for .astro, .md and .mdx files
  - Fixed cases where our TypeScript plugin would fail to load under certain circumstance
  - Fixed certain cases where Go to definition / implementation would fail
- 291ff7c: Migrate the language-server to use a new TSX output using the Astro compiler. This should make things such as autocomplete and hover information much more accurate, in addition to bringing support for numerous Astro features that were previously not working (such as support for the shorthand syntax for props, support for `is:raw` and more!)

### Patch Changes

- Updated dependencies [c8cdef9]
  - @astrojs/ts-plugin@0.4.0

## 0.28.3

### Patch Changes

- 6fecee2: Update Prettier plugin to 0.7.0

## 0.28.2

### Patch Changes

- 1f9ecaa: Fix numbers inside HTML attributes not being properly highlighted

## 0.28.1

### Patch Changes

- c2a6829: Update Prettier plugin to 0.6.0

## 0.28.0

### Minor Changes

- 4eeb0f3: Fix numerous issues related to file renames, deletes and moves not being properly caught by the extension and resulting in false positives
- 9b559ca: Add support for getting updated code from unsaved Astro, Svelte and Vue files

### Patch Changes

- 7492907: Add support for import completions of .md, .mdx and .html files
- 8d352de: Fix Organize Imports sometimes adding code to script tags
- f4a8513: Fix completions of component props not working if a CSS file was imported before the component

## 0.27.0

### Minor Changes

- a88e58b: Add support for Go to References
- 796d2d2: Add support for finding file references (Right click about anywhere / Command > Astro: Find File References"
- 2a8fba0: Add support for Go to Implementation inside Astro files

### Patch Changes

- a3daea4: Improve completions on the Fragment element, add completions for slot on components
- 8582a3d: Add support for syntax highlighting for event handlers

## 0.26.2

### Patch Changes

- a8ea743: Empty changeset for failed deploy

## 0.26.1

### Patch Changes

- c4f7a36: Trying desperately to figure deployment out

## 0.26.0

### Minor Changes

- c4f7a36: Update language-server

## 0.24.4

### Patch Changes

- 96957ac: Fix extension not working properly inside the browser

## 0.24.3

### Patch Changes

- 7390abe: We're in deploy hell, but this time it'll work

## 0.24.2

### Patch Changes

- 6b2ca00: Retry deploy again

## 0.24.1

### Patch Changes

- 180ade5: Empty changeset for failed publish

## 0.24.0

### Minor Changes

- b66ae70: Update the VS Code extension to use a bundled version of the language server for better performance and compatibility with running the extension in the web
- 5a583d3: TypeScript will now be loaded from VS Code / the workspace instead of being bundled inside the language server

### Patch Changes

- Updated dependencies [b66ae70]
  - @astrojs/ts-plugin@0.3.0

## 0.23.3

### Patch Changes

- 150946c: Publish failed
- Updated dependencies [150946c]
  - @astrojs/language-server@0.23.3

## 0.23.2

### Patch Changes

- Updated dependencies [b13fb51]
  - @astrojs/language-server@0.23.2

## 0.23.1

### Patch Changes

- Updated dependencies [422376e]
  - @astrojs/language-server@0.23.1

## 0.23.0

### Patch Changes

- 56c14f8: Fix a regression with how VS Code handle unbalanced brackets since 1.70
- Updated dependencies [b6c95f2]
- Updated dependencies [1dcef68]
  - @astrojs/language-server@0.23.0

## 0.22.0

### Patch Changes

- f3777ac: Added settings to configure the path to the language server and the runtime to use to run it
- Updated dependencies [61620f1]
- Updated dependencies [9337f00]
- Updated dependencies [d5aafc0]
  - @astrojs/language-server@0.22.0

## 0.21.1

### Patch Changes

- Updated dependencies [0e9d7d0]
- Updated dependencies [3f79dbf]
  - @astrojs/language-server@0.21.1

## 0.21.0

### Minor Changes

- 574b75d: Remove support for the Markdown component

### Patch Changes

- 81f3aa5: Added a debug command to show the currently opened document's TSX output
- Updated dependencies [81f3aa5]
- Updated dependencies [574b75d]
- Updated dependencies [d23ba22]
  - @astrojs/language-server@0.21.0

## 0.20.4

### Patch Changes

- a3a13d1: Fix extension failing to send a notification when ts|jsconfig.json was updated
- a04124c: Fixed syntax highlighting not working properly for components with @, \_ and . in them

## 0.20.3

### Patch Changes

- Updated dependencies [081cf24]
  - @astrojs/language-server@0.20.3

## 0.20.2

### Patch Changes

- bd47f6e: Fix changes to an Astro config file causing the extension to crash, fixed JSON modules not being updated properly

## 0.20.1

### Patch Changes

- Updated dependencies [e6996f5]
- Updated dependencies [4589c2b]
  - @astrojs/language-server@0.20.1

## 0.20.0

### Patch Changes

- Updated dependencies [fa3f0f7]
- Updated dependencies [ba0fab1]
  - @astrojs/language-server@0.20.0

## 0.19.6

### Patch Changes

- Updated dependencies [4c1045d]
  - @astrojs/language-server@0.19.6

## 0.19.5

### Patch Changes

- 421ab52: Added a new setting (`astro.typescript.allowArbitraryAttributes`) to enable support for arbitrary attributes
- Updated dependencies [421ab52]
- Updated dependencies [06e3c95]
- Updated dependencies [301dcfb]
- Updated dependencies [dd1283b]
  - @astrojs/language-server@0.19.5

## 0.19.4

### Patch Changes

- Updated dependencies [1033856]
  - @astrojs/language-server@0.19.4

## 0.19.3

### Patch Changes

- Updated dependencies [49ff4ef]
- Updated dependencies [14cbf05]
  - @astrojs/language-server@0.19.3

## 0.19.2

### Patch Changes

- Updated dependencies [7de4967]
  - @astrojs/language-server@0.19.2

## 0.19.1

### Patch Changes

- 59e8ad6: Update README, disable frontmatter indenting by default
- fec2817: Improved syntax highlighting, auto-indentation and auto-closing
- Updated dependencies [729dff5]
- Updated dependencies [05a48c2]
- Updated dependencies [fe2d26b]
  - @astrojs/language-server@0.19.1

## 0.19.0

### Minor Changes

- a97b9a4: Add support for Inlay Hints. Minimum VS Code version supported starting from this update is 1.67.0 (April 2022)

### Patch Changes

- Updated dependencies [a97b9a4]
  - @astrojs/language-server@0.19.0

## 0.18.1

### Patch Changes

- 666739a: Revert update to latest LSP and inlay hints support
- Updated dependencies [666739a]
  - @astrojs/language-server@0.18.1

## 0.18.0

### Minor Changes

- d3c6fd8: Add support for formatting
- 09e1163: Updated language server to latest version of LSP, added support for Inlay Hints

### Patch Changes

- Updated dependencies [d3c6fd8]
- Updated dependencies [09e1163]
- Updated dependencies [fcaba8e]
- Updated dependencies [4138005]
- Updated dependencies [76ff46a]
  - @astrojs/language-server@0.18.0

## 0.17.0

### Patch Changes

- Updated dependencies [3ad0f65]
- Updated dependencies [2e9da14]
  - @astrojs/language-server@0.17.0

## 0.16.1

### Patch Changes

- Updated dependencies [ad5a5e5]
- Updated dependencies [1bd790d]
  - @astrojs/language-server@0.16.1

## 0.16.0

### Patch Changes

- 1bcae45: Remove support for Node 12 (VS Code versions under 1.56)
- Updated dependencies [b485acd]
- Updated dependencies [1cff04c]
- Updated dependencies [1bcae45]
- Updated dependencies [9abff62]
- Updated dependencies [c8d81a1]
  - @astrojs/language-server@0.16.0

## 0.15.0

### Patch Changes

- Updated dependencies [7978de1]
- Updated dependencies [3ac74bc]
- Updated dependencies [6bb45cb]
  - @astrojs/language-server@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies [9118c46]
- Updated dependencies [9ea5b97]
- Updated dependencies [dbf624a]
  - @astrojs/language-server@0.14.0

## 0.13.4

### Patch Changes

- 74c9961: Fixed Astro syntax to detect `<Markdown />` component correctly
- Updated dependencies [5874655]
  - @astrojs/language-server@0.13.4

## 0.13.3

### Patch Changes

- Updated dependencies [1fb21ff]
- Updated dependencies [99d7536]
- Updated dependencies [b363c00]
  - @astrojs/language-server@0.13.3

## 0.13.2

### Patch Changes

- Updated dependencies [aff8b76]
  - @astrojs/language-server@0.13.2

## 0.13.1

### Patch Changes

- ea74fdb: Publish failed
- Updated dependencies [ea74fdb]
  - @astrojs/language-server@0.13.1

## 0.13.0

### Minor Changes

- 82b8891: Add HTML hover info, fix Astro directives producing errors, fix missing children property for JSX based frameworks

### Patch Changes

- Updated dependencies [9f4f907]
- Updated dependencies [82b8891]
- Updated dependencies [c09116f]
  - @astrojs/language-server@0.13.0

## 0.12.1

### Patch Changes

- Updated dependencies [49955c6]
  - @astrojs/language-server@0.12.1

## 0.12.0

### Minor Changes

- 8a58a56: Refactor the language-server, fixes many issues related to imports, add support for completions in multiple style tags

### Patch Changes

- Updated dependencies [8a58a56]
  - @astrojs/language-server@0.12.0

## 0.11.0

### Patch Changes

- d056cd5: Fixes production bugs in extension
- Updated dependencies [d056cd5]
- Updated dependencies [fd92a85]
  - @astrojs/language-server@0.11.0
  - @astrojs/ts-plugin@0.2.1

## 0.9.3

### Patch Changes

- c4d43b4: Deploy to OpenVSX
- Updated dependencies [c4d43b4]
  - @astrojs/language-server@0.9.3

## 0.9.2

### Patch Changes

- 91404d1: Enable publishing to OpenVSX
- Updated dependencies [91404d1]
  - @astrojs/language-server@0.9.2

## 0.9.1

### Patch Changes

- 7dc85cc: Add support for Emmet inside components, upgrade Emmet version
- Updated dependencies [7dc85cc]
  - @astrojs/language-server@0.9.1

## 0.9.0

### Minor Changes

- 6b6b47a: Remove internal astro.d.ts files, instead prefer the one provided by Astro itself

### Patch Changes

- Updated dependencies [6b6b47a]
  - @astrojs/language-server@0.9.0
  - @astrojs/ts-plugin@0.2.0

## 0.8.10

### Patch Changes

- 8878324: Add feature to reload language server on ts/jsconfig change
- Updated dependencies [5b16fb4]
  - @astrojs/language-server@0.8.10

## 0.8.9

### Patch Changes

- Updated dependencies [d0485a2]
  - @astrojs/language-server@0.8.9

## 0.8.8

### Patch Changes

- Updated dependencies [526d5c7]
  - @astrojs/language-server@0.8.8

## 0.8.7

### Patch Changes

- Updated dependencies [897ab35]
  - @astrojs/language-server@0.8.7

## 0.8.6

### Patch Changes

- Updated dependencies [97559b6]
- Updated dependencies [4c93d24]
  - @astrojs/language-server@0.8.6

## 0.8.5

### Patch Changes

- f1f3091: Fix commenting, namespaced elements, and Fragment typings
- Updated dependencies [f1f3091]
  - @astrojs/language-server@0.8.5
  - @astrojs/ts-plugin@0.1.1

## 0.8.4

### Patch Changes

- Updated dependencies [481e009]
  - @astrojs/language-server@0.8.4

## 0.8.3

### Patch Changes

- cad5430: Fix plain script and style blocks
- Updated dependencies [fef3091]
  - @astrojs/language-server@0.8.3

## 0.8.2

### Patch Changes

- a408131: Several fixes for the syntax highlighter
- Updated dependencies [528c6bd]
  - @astrojs/language-server@0.8.2

## 0.8.1

### Patch Changes

- Updated dependencies [b20db6e]
  - @astrojs/language-server@0.8.1

## 0.8.0

### Minor Changes

- cf48420: Adds syntax highlighting support for Astro fenced codeblocks in all Markdown files

## 0.7.20

### Patch Changes

- 5034f23: Adds support for running as a [Web Extension](https://code.visualstudio.com/api/extension-guides/web-extensions)

## 0.7.19

### Patch Changes

- 2910b03: Add support for at-prefixed attributes
- Updated dependencies [2910b03]
  - @astrojs/language-server@0.7.19

## 0.7.18

### Patch Changes

- Updated dependencies [12b4ed3]
  - @astrojs/language-server@0.7.18

## 0.7.17

### Patch Changes

- Updated dependencies [7c6f6a6]
  - @astrojs/language-server@0.7.17

## 0.7.16

### Patch Changes

- Updated dependencies [b6f44d4]
- Updated dependencies [4166283]
  - @astrojs/language-server@0.7.16

## 0.7.15

### Patch Changes

- Updated dependencies [6340a79]
  - @astrojs/language-server@0.7.15

## 0.7.14

### Patch Changes

- Updated dependencies [e0facf6]
- Updated dependencies [3c903c3]
- Updated dependencies [b0a8bc1]
  - @astrojs/language-server@0.7.14

## 0.7.13

### Patch Changes

- Updated dependencies [1b2afc7]
  - @astrojs/language-server@0.7.13

## 0.7.12

### Patch Changes

- Updated dependencies [553969e]
- Updated dependencies [b4c1b70]
  - @astrojs/language-server@0.7.12

## 0.7.11

### Patch Changes

- Updated dependencies [02bcb91]
  - @astrojs/language-server@0.7.11

## 0.7.10

### Patch Changes

- Updated dependencies [1958d51]
- Updated dependencies [f558e54]
  - @astrojs/language-server@0.7.10

## 0.7.9

### Patch Changes

- Updated dependencies [6c952ae]
  - @astrojs/language-server@0.7.9

## 0.7.8

### Patch Changes

- Updated dependencies [f2f7fc8]
  - @astrojs/language-server@0.7.8

## 0.7.7

### Patch Changes

- Updated dependencies [6501757]
  - @astrojs/language-server@0.7.7

## 0.7.6

### Patch Changes

- Updated dependencies [ea2d56d]
  - @astrojs/language-server@0.7.6

## 0.7.4

### Patch Changes

- Updated dependencies [6604c9f]
  - @astrojs/language-server@0.7.4

## 0.7.3

### Patch Changes

- ae4a9e5: Provides special highlighting for component names
- Updated dependencies [8f7bd34]
  - @astrojs/language-server@0.7.3

## 0.7.2

### Patch Changes

- 1b3a832: Adds diagnostics (errors and warnings)
- Updated dependencies [1b3a832]
  - @astrojs/language-server@0.7.2

## 0.7.1

### Patch Changes

- Updated dependencies [7874c06]
  - @astrojs/language-server@0.7.1

## 0.7.1

### Patch Changes

- 25a7f22: Publishing new version

## 0.7.0

### Patch Changes

- Updated dependencies [72d3ff0]
  - @astrojs/language-server@0.7.0

## 0.6.1

- Makes the v0.6.0 features actually work 😅

## 0.6.0

- Fixes bug with signature help not appearing in the component script section.
- Adds completion suggestions for `Astro.*` APIs in the component script.
- Adds support for Hover based hints in the component script section.
- Fixes bug with Go to Definition (cmd + click) for Components.

## 0.5.0

- Bug fixes, dependency updates

## 0.4.3

### Patch Changes

- Improve support for <Markdown> component
- Bug fixes and improvements

## 0.4.2

### Patch Changes

- b3886c2: Added support for new <Markdown> component

## 0.4.1

### Patch Changes

- Updated VS Code Marketplace banner

## 0.4.0

### Minor Changes

- 06e2597: Adds support for import suggestions

### Patch Changes

- Updated dependencies [06e2597]
  - astro-languageserver@0.4.0
