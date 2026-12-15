---
'@astrojs/cloudflare': patch
---

Fixes the Wrangler migration error message, which suggested running `npx cf migrate --bundler vite`. The `cf` CLI has no `--bundler` flag, so the message now suggests `npx cf migrate`.
