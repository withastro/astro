---
'@astrojs/cloudflare': patch
---

Removes the unsupported `--bundler vite` flag from the `cf migrate` hint when a Wrangler config is detected without `cloudflare.config.ts`
