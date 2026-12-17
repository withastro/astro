---
'astro': minor
---

Adds `experimental.standardSchema` to enable [Standard Schema](https://standardschema.dev/) validators in build-time and live content collections, loaders, and JSON actions

The flag is off by default. Enable it in `astro.config.mjs` to use validators such as Valibot or ArkType and the field helpers from `astro/content/fields`. Existing Zod 4 schemas work with either setting.

```js
import { defineConfig } from 'astro/config';

export default defineConfig({
  experimental: { standardSchema: true },
});
```

#### Content collections

Pass a schema to `defineCollection()` or `defineLiveCollection()` to validate entries and infer the type of `entry.data` from the parsed output.

With the flag enabled, you can use `experimental_image()` and `experimental_reference()` in schema transforms, including Zod 4 transforms. For example, this Valibot schema in `src/content.config.ts` turns a cover path into image metadata and an author ID into a reference you can pass to `getEntry()`:

```ts
import { defineCollection } from 'astro:content';
import { experimental_image, experimental_reference } from 'astro/content/fields';
import { glob } from 'astro/loaders';
import * as v from 'valibot';

const authors = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/authors' }),
});

const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/blog' }),
  schema: v.object({
    title: v.string(),
    cover: v.pipe(v.string(), v.transform(experimental_image)),
    author: v.pipe(v.string(), v.transform((id) => experimental_reference('authors', id))),
  }),
});

export const collections = { authors, blog };
```

A build-time loader can provide a default validator with `schema` or return one from `createSchema()`. A schema in the collection config takes precedence. The second type parameter of `Loader` lets you specify the validator type and defaults to Zod 4.

To get a `.schema.json` file for editor autocompletion, use a validator that also implements [Standard JSON Schema](https://standardschema.dev/json-schema). Otherwise, Astro warns and skips that file. Entry validation and TypeScript inference still work.

#### Action inputs

For JSON actions, pass a Standard Schema validator as `input` to `defineAction()`. Astro passes the parsed output to the handler. If validation fails, Astro returns an `ActionInputError` without calling the handler.

For form actions (`accept: 'form'`), `input` still requires a Zod 4 schema, even with the flag enabled. To validate form fields yourself, omit `input`. The handler receives the submitted `FormData`.

For example, install [`@standard-community/standard-form`](https://github.com/standard-community/standard-form) and `valibot` to validate a form in `src/actions/index.ts`. `parseFormData()` converts the guest count to a number before validation. Throw `ActionInputError` to report field errors to the caller:

```ts
import { parseFormData } from '@standard-community/standard-form';
import { ActionInputError, defineAction } from 'astro:actions';
import * as v from 'valibot';

const schema = v.object({
  email: v.pipe(v.string(), v.email()),
  guests: v.pipe(v.number(), v.integer(), v.minValue(1)),
});

export const server = {
  rsvp: defineAction({
    accept: 'form',
    handler: async (formData) => {
      const result = await parseFormData(schema, formData);
      if (result.issues) {
        throw new ActionInputError(result.issues);
      }
      return result.value;
    },
  }),
};
```
