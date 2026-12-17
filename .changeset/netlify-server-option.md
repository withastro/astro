---
'@astrojs/netlify': minor
---

Adds an `onDemandRendering` option. Set it to `'server'` to serve on-demand rendered pages with [Netlify Server](https://docs.netlify.com/build/server/) instead of a Netlify Function.

```js
// astro.config.mjs
import netlify from '@astrojs/netlify';
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'server',
  adapter: netlify({ onDemandRendering: 'server' }),
});
```

Netlify Server runs your site as a long-lived Node.js process, so module-level state such as connection pools and caches is kept between requests. The adapter emits the server through the Netlify Frameworks API in `.netlify/v2/server/`, so your project must not have its own server entry file in `netlify/server/`.

To configure the server, pass an object instead. Each setting takes precedence over the same setting in the `[server]` section of `netlify.toml`:

```js
adapter: netlify({
  onDemandRendering: {
    type: 'server',
    region: 'fra',
    size: 'medium',
    scale: { min: 1, max: 3 },
    excludedPath: ['/legacy/*'],
  },
}),
```

The SSR function and edge middleware take settings the same way:

```js
adapter: netlify({
  onDemandRendering: { type: 'functions', memory: '2gb', region: 'fra' },
  middlewareMode: { type: 'edge', onError: 'bypass', excludedPath: ['/health'] },
}),
```

The function accepts `excludedPath`, `memory` or `vcpu`, `rateLimit` and `region`. The edge middleware accepts `excludedPath`, `onError` and `rateLimit`; its `excludedPath` adds to the paths the adapter always excludes.

`Astro.locals.netlify.context` is now typed as the context functions and Netlify Server receive, which has no `next()` method. Calling `context.next()` there already threw at runtime, and is now a type error too.

Netlify Server requires Netlify CLI 27.23.1 or later (Netlify Build 37.10.2 or later) to deploy. Older versions don't detect the server, so the deploy has no on-demand rendering.

In a monorepo, run `netlify deploy` from the repository root and pick the project with `--filter <package>`. Deploying from inside the project's folder can skip part of the adapter's output, such as the edge middleware.

The adapter also leaves out any rewrite to `/.netlify/functions/ssr` when it writes `_redirects`. The SSR function and the server already receive every request that no static file matches.
