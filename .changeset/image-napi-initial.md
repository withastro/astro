---
'@astrojs/image-napi': minor
---

Adds `@astrojs/image-napi`, an image service powered by [`@napi-rs/image`](https://image.napi.rs), a Rust-powered image processing library

It can be used as an alternative to the default Sharp service, for example on platforms where Sharp is not available, or for better performance in select cases. It supports every option of Astro's `<Image />` and `<Picture />` components, and outputs WebP, AVIF, PNG and JPEG:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import { napiImageService } from '@astrojs/image-napi';

export default defineConfig({
  image: { service: napiImageService() },
});
```

See the [package README](https://github.com/withastro/astro/tree/main/packages/image-napi#readme) for the encoder and resize options.
