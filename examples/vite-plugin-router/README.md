# Astro routing in Vite

Astro's file-based routing in a plain Vite project. There is no `astro` package: `@astrojs/vite-plugin-astro` compiles the `.astro` files, and `@astrojs/vite-plugin-router` serves the pages and endpoints in `src/pages/` from `vite dev` and prerenders them with `vite build`.

- `vite.config.js` adds `router()` and `astro()`.
- `src/pages/index.astro` lists the posts, and `src/pages/blog/[slug].astro` renders one page for each path its `getStaticPaths()` returns.
- `src/pages/posts.json.ts` is an endpoint, and `src/pages/404.astro` is the page for unknown paths.

| Command        | Action                                        |
| :------------- | :-------------------------------------------- |
| `pnpm dev`     | Starts Vite's dev server                      |
| `pnpm build`   | Prerenders the pages and endpoints to `dist/` |
| `pnpm preview` | Serves `dist/` with Vite's preview server     |
