---
'astro': minor
---

Adds support for experimental collection metadata

Collection metadata lets code recognize the content collections of a project without knowing their names. A library can find the collections its loader creates, or the ones you mark for it, and work with them from pages, integrations, and Markdown plugins.

To enable this feature, add the experimental flag in your Astro config:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';

export default defineConfig({
  experimental: {
    collectionMetadata: true,
  },
});
```

#### Collection descriptors

Descriptors are serializable values that let code recognize a collection without knowing its name. Loaders declare them with a `descriptors` property, typed by the `Loader` and `LiveLoader` generics, and you can add or override them with the `descriptors` option of `defineCollection()` and `defineLiveCollection()`. `getCollectionsMetadata()` returns the descriptors of each collection with their types, so editors autocomplete them:

```ts
// a library's loader
export function docsLoader(): Loader<{ myDocs: 'docs' }> {
  return {
    name: 'my-docs-loader',
    descriptors: { myDocs: 'docs' },
    load: async (context) => {
      // ...
    },
  };
}
```

#### Listing collections

Adds experimental `getCollectionsMetadata()`, which lists the content collections of your project without loading their entries.

With the new `experimental.collectionMetadata` flag, `getCollectionsMetadata()` from `astro:content` returns every build-time and live collection, with its name, its type, the name of its loader, and its descriptors:

```ts
// a page injected by the same library
import { getCollection, getCollectionsMetadata } from 'astro:content';

const docs = (await getCollectionsMetadata())
  .filter((collection) => collection.type === 'build-time')
  .filter((collection) => collection.descriptors.myDocs === 'docs');

for (const { name } of docs) {
  const entries = await getCollection(name);
}
```

To give TypeScript the collections you found, use the `CollectionMetadataWith` type in a type guard. It keeps the collections that have the descriptors you pass, and optionally one type of collection:

```ts
import type { CollectionMetadata, CollectionMetadataWith } from 'astro:content';

type DocsCollection = CollectionMetadataWith<{ myDocs: 'docs' }, 'build-time'>;

function isDocsCollection(collection: CollectionMetadata): collection is DocsCollection {
  return collection.type === 'build-time' && collection.descriptors.myDocs === 'docs';
}
```

#### Integration hooks

Adds an experimental `astro:collections:resolved` integration hook, which receives the metadata of the build-time content collections of the project.

With the `experimental.collectionMetadata` flag enabled, integrations can learn about the collections of a project before any loader runs, for example to configure Markdown plugins for the collections they recognize. The hook is called during the content sync, after `astro:config:done`:

- In `astro build`, on every build, before `astro:build:start`. The build hasn't loaded any module with Vite yet, except the modules your content config imports, which are loaded to read it.
- In `astro dev`, after `astro:server:setup` and before `astro:server:start`, and again when the content config changes.

```js
export default function myIntegration() {
  return {
    name: 'my-integration',
    hooks: {
      'astro:collections:resolved': ({ collections }) => {
        const docs = collections.filter((collection) => collection.descriptors.myDocs === 'docs');
      },
    },
  };
}
```

Adds experimental access to the collections of a build in the `astro:build:done` integration hook.

With the experimental `collectionMetadata` flag enabled, `astro:build:done` receives the metadata of the build-time collections, and their entries, for example to validate or post-process content after a build:

```js
export default function myIntegration() {
  return {
    name: 'my-integration',
    hooks: {
      'astro:build:done': async ({ collections }) => {
        const docs = collections.metadata.filter((collection) => collection.descriptors.myDocs === 'docs');
        for (const { name } of docs) {
          const entries = await collections.entries(name, { content: false });
        }
      },
    },
  };
}
```

`entries()` returns the entries as the build's sync wrote them, with references and images unresolved. With `{ content: false }`, entries are returned without `body` and `rendered`. Live collections have no entries at build time.

#### Markdown plugins

Adds the metadata of the content collection being rendered to the data of Markdown plugins.

With the experimental `collectionMetadata` flag enabled, remark, rehype and Sätteri plugins can read the collection of the entry they render from `file.data.astro.collection` (`ctx.data.astro.collection` in Sätteri), for example to change how they render the collections a library recognizes by their descriptors:

```js
export function remarkDocs() {
  return (tree, file) => {
    if (file.data.astro.collection?.descriptors.myDocs !== 'docs') return;
    // ...
  };
}
```

It is set for Markdown rendered by the `glob()` loader and by `renderMarkdown()` in custom loaders. It is `undefined` for Markdown outside collections.

Adds the metadata of the content collection to the data of Markdown plugins compiling MDX and `deferRender` entries.

With the experimental `collectionMetadata` flag enabled, remark, rehype and Sätteri plugins can read `file.data.astro.collection` when they compile an MDX entry, or a Markdown entry loaded with `deferRender: true`. A file loaded by more than one collection is compiled once for all of them, so its collection is left `undefined`.

For more information on enabling and using this feature in your project, see the [experimental collection metadata docs](https://docs.astro.build/en/reference/experimental-flags/collection-metadata/).

To share feedback on this feature, comment on the [enhanced content collections RFC](https://github.com/withastro/roadmap/pull/1459).
