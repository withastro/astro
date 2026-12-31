---
'astro': patch
---

Fixes several cases where forms were not submitted correctly with `<ClientRouter />`:

- `navigate()` no longer throws `TypeError: Illegal invocation` when called with `formData` and no `sourceElement`, or with a `sourceElement` that does not belong to a form
- Forms with a `target` and submit buttons with a `formtarget`, such as `_blank`, now open the response there instead of replacing the current page
- `formmethod` is now case-insensitive, so `formmethod="GET"` no longer sends a `POST` request
- A relative `formaction` on a `GET` form no longer throws an error and causes a full page load
