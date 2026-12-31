---
'@astrojs/react-renderer': patch
'@astrojs/react': patch
---

Fixes a string passed to a React component as the `children` prop (for example `<Button children={label} />` or a spread object with a `children` key) being rendered as HTML instead of text. It now renders the same as `<Button>{label}</Button>`.
