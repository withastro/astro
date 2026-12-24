---
'astro': patch
'@astrojs/underscore-redirects': patch
'@astrojs/netlify': patch
'@astrojs/cloudflare': patch
---

Fixes dynamic redirects to external URLs, such as `'/ext/[slug]': 'https://example.org/[slug]'`. Route params are now filled into the external URL, so `/ext/hello` redirects to `https://example.org/hello`. Params in the URL's host are left as written, so a request can't change which site the redirect leads to. The generated `_redirects` file also no longer points these redirects back at their own path, which made them loop on Netlify and Cloudflare.
