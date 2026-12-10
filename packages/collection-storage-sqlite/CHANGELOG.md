# @astrojs/collection-storage-sqlite

## 0.1.0

### Minor Changes

- [#18632](https://github.com/withastro/astro/pull/18632) [`59b3b13`](https://github.com/withastro/astro/commit/59b3b13ae9c98e9b3e79f5c18cd291d3b4a15200) Thanks [@ematipico](https://github.com/ematipico)! - Adds `@astrojs/collection-storage-sqlite`, a collection storage driver that keeps the entries of content collections in a local SQLite file or a remote libSQL database, such as Turso. It requires the experimental `collectionStorageDrivers` flag.
  
  Install it together with `@libsql/client`, which must be a dependency of your project:
  
  ```sh
  pnpm add @astrojs/collection-storage-sqlite @libsql/client
  ```
  
  ```ts
  // src/content.config.ts
  import { defineCollection } from 'astro:content';
  import { glob } from 'astro/loaders';
  import { sqlite } from '@astrojs/collection-storage-sqlite';
  
  const docs = defineCollection({
    loader: glob({ pattern: '**/*.md', base: './src/docs' }),
    storage: sqlite({ url: 'libsql://docs-example.turso.io', authTokenEnv: 'DOCS_DATABASE_TOKEN' }),
  });
  ```
  
  The driver reads the auth token of a remote database with `getSecret()` from `astro:env/server`, so the token is never written into your build.
  
  The driver lists and deletes snapshots, so integrations can remove the snapshots of earlier builds in the `astro:build:done` hook.
  
  For more information on enabling and using this feature in your project, see the [experimental collection storage drivers docs](https://docs.astro.build/en/reference/experimental-flags/collection-storage-drivers/).
  
  To share feedback on this feature, comment on the [enhanced content collections RFC](https://github.com/withastro/roadmap/pull/1459).
