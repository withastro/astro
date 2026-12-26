---
'@astrojs/cloudflare': patch
---

Fixes the migration command suggested when a project has a Wrangler config file but no `cloudflare.config.ts`. It is now `npx cf migrate`, without the `--bundler vite` option that `cf` rejects
