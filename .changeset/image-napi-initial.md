---
'@astrojs/image-napi': minor
---

Adds `@astrojs/image-napi`, an image service powered by [`@napi-rs/image`](https://image.napi.rs)

`@napi-rs/image` is written in Rust and ships as a single prebuilt binary. The service supports every option of Astro's `<Image />` and `<Picture />` components, and outputs WebP, AVIF, PNG and JPEG:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import { napiImageService } from '@astrojs/image-napi';

export default defineConfig({
  image: { service: napiImageService() },
});
```

See the [package README](https://github.com/withastro/astro/tree/main/packages/image-napi#readme) for the encoder and resize options.
