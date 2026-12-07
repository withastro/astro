---
'astro': patch
'@astrojs/runtime': patch
'@astrojs/vite-plugin-astro': patch
---

Updates the Astro compiler to `0.6.0`, which fixes a crash (`SIGILL`) when loading the compiler on x64 Linux CPUs without AVX2 or BMI2 support. [Changelog](https://github.com/withastro/compiler-rs/releases/tag/%40astrojs%2Fcompiler-rs%400.6.0)
