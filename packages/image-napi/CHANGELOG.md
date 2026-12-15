# @astrojs/image-napi

## 0.1.0

### Minor Changes

- [#18538](https://github.com/withastro/astro/pull/18538) [`559a8e3`](https://github.com/withastro/astro/commit/559a8e35fac7b04205f91eec89337e1bf099e2a6) Thanks [@Princesseuh](https://github.com/Princesseuh)! - Adds `@astrojs/image-napi`, an image service powered by [`@napi-rs/image`](https://image.napi.rs), a Rust-powered image processing library
  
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
