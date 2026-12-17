---
'astro': minor
---

Adds `DataMap` and `LiveDataMap` interfaces that infer collection types from your content config

For build-time collections, `entry.data` uses the output type of the collection schema or, if you omit it, the type provided by the loader's schema. Without either, `entry.data` is `any`. For live collections, a schema overrides the loader's data type and preserves its filter and error types.

#### Typing collections by hand

Augment `DataMap` to declare the data type of a collection that Astro can't infer. Each key is a collection name and each value is the type of `entry.data`:

```ts
declare module 'astro:content' {
  interface DataMap {
    blog: { title: string; draft: boolean };
  }
}
```

Augment `LiveDataMap` for a live collection. Declare only the properties you need:

- `data` is what the loader returns
- `entryFilter` and `collectionFilter` are what `getLiveEntry()` and `getLiveCollection()` accept
- `error` is what the loader can fail with

```ts
declare module 'astro:content' {
  interface LiveDataMap {
    products: { data: { name: string; price: number }; entryFilter: { sku: string } };
  }
}
```
