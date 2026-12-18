# @astrojs/ts-content-mapper

A [TypeScript content mapper](https://www.typescriptlang.org/docs/handbook/content-mappers/introduction.html) for `.astro` files. It lets TypeScript 7.1+ (`tsc`) parse and type-check Astro components directly, without needing to use a different language server or CLI Tool.

## Usage

Install the package, then register it in your `tsconfig.json`. It handles `.astro` files by default:

```json
{
  "compilerOptions": {
    // ...
  },
  "contentMappers": [
    {
      "package": "@astrojs/ts-content-mapper"
    }
  ]
}
```

Content mappers run arbitrary code from `node_modules` during compilation, so TypeScript requires an explicit opt-in flag:

```sh
tsc --noEmit --runExternalCode
```

## Editor support

In VS Code with the [TypeScript 7 extension](https://marketplace.visualstudio.com/items?itemName=TypeScriptTeam.native-preview), the [Astro extension](https://marketplace.visualstudio.com/items?itemName=astro-build.astro-vscode) registers a bundled copy of this mapper for `.astro` files that aren't part of a project configuring it. Projects that list it in `contentMappers` use their installed version.
