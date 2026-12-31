# @astrojs/image-napi

This package provides an Astro image service powered by [`@napi-rs/image`](https://image.napi.rs).

## Usage

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import { napiImageService } from '@astrojs/image-napi';

export default defineConfig({
  image: { service: napiImageService() },
});
```

## Configuration

`napiImageService()` accepts options that set the defaults for every image. A `quality` set on an individual image still takes precedence.

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import { napiImageService, ChromaSubsampling, FastResizeFilter } from '@astrojs/image-napi';

export default defineConfig({
  image: {
    service: napiImageService({
      filter: FastResizeFilter.Mitchell,
      jpeg: { quality: 75 },
      webp: { lossless: true },
      avif: { quality: 60, speed: 6, chromaSubsampling: ChromaSubsampling.Yuv420 },
    }),
  },
});
```

| Option             | Default                     | Description                                                                                  |
| ------------------ | --------------------------- | -------------------------------------------------------------------------------------------- |
| `limitInputPixels` | `16383 * 16383`             | Largest source image, in pixels, that the service will process. Set to `false` for no limit. |
| `filter`           | `FastResizeFilter.Lanczos3` | Resampling filter used when resizing.                                                        |
| `jpeg`             | `{ quality: 80 }`           | JPEG quality.                                                                                |
| `webp`             | `{ quality: 80 }`           | WebP quality. Set `lossless: true` to encode lossless WebP, which ignores `quality`.         |
| `avif`             | `{ quality: 50 }`           | AVIF options: `quality`, `alphaQuality`, `speed`, `threads` and `chromaSubsampling`.         |
| `png`              |                             | PNG options: `compressionType` (`CompressionType`) and `filterType` (`FilterType`).          |

You can also import the following types when you want to customize the image service behavior: `ChromaSubsampling`, `CompressionType`, `FastResizeFilter`, and `FilterType`.

## Support

- Get help in the [Astro Discord][discord]. Post questions in our `#support` forum, or visit our dedicated `#dev` channel to discuss current development and more!

- Check our [Astro Image Documentation][astro-images] for more on image services.

- Submit bug reports and feature requests as [GitHub issues][issues].

## Contributing

This package is maintained by Astro's Core team. You're welcome to submit an issue or PR! These links will help you get started:

- [Contributor Manual][contributing]
- [Code of Conduct][coc]
- [Community Guide][community]

## License

MIT

Copyright (c) 2023–present [Astro][astro]

[astro]: https://astro.build/
[contributing]: https://github.com/withastro/astro/blob/main/CONTRIBUTING.md
[coc]: https://github.com/withastro/.github/blob/main/CODE_OF_CONDUCT.md
[community]: https://github.com/withastro/.github/blob/main/COMMUNITY_GUIDE.md
[discord]: https://astro.build/chat/
[issues]: https://github.com/withastro/astro/issues
[astro-images]: https://docs.astro.build/en/guides/images/
