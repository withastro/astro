---
'@astrojs/cloudflare': minor
---

Adds image transformation in development for `imageService: 'cloudflare'`

`astro dev` now generates `/cdn-cgi/image/` URLs, which Miniflare transforms locally, instead of serving images untransformed. Images from local hosts allowed by `image.domains` and `image.remotePatterns`, such as a CMS on `localhost`, are also transformed in development.
