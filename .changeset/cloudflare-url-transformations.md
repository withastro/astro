---
'@astrojs/cloudflare': minor
---

Adds automatic configuration of Cloudflare's `/cdn-cgi/image/` URL transformations for `imageService: 'cloudflare'`

The adapter now enables `images.urlTransformations` for the deployed Worker, so `/cdn-cgi/image/` URLs work on `workers.dev` and without a zone setting. This replaces any URL transformations setting the Worker would otherwise inherit from its zone, so `/cdn-cgi/image/` URLs for origins that Astro doesn't allow are refused. Remote images allowed by `image.domains` and `image.remotePatterns`, and images served from `build.assetsPrefix`, are added to `allowedOrigins`; images from the Worker's own zone are always allowed.

An `image.remotePatterns` entry without a `hostname` allows images from any origin, and the build logs a warning. Entries Cloudflare can't allow, such as `localhost`, are ignored with a warning. The build fails if the result has more than 10 origins.

If you set `images.urlTransformations` in your `cloudflare.config.ts`, the adapter leaves it unchanged.
