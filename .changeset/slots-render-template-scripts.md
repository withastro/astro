---
'@astrojs/runtime': patch
---

Fixes `Astro.slots.render()` dropping a component's script when the component appears first inside a `<template>` and again outside it. The script now renders after the instance outside the template too, as it does with `<slot />`.
