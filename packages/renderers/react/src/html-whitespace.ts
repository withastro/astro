// Only these characters are whitespace in HTML. `String#trim()` and `\s` also match U+00A0 and other
// Unicode spaces, which the server sees as written (often as `&nbsp;` or `&emsp;`) while the client sees
// them as the browser serializes them, so using either would make the two sides build different trees.
// See: https://github.com/withastro/astro/issues/18934
const LEADING = /^[\t\n\f\r ]+/;
const TRAILING = /[\t\n\f\r ]+$/;
const ONLY = /^[\t\n\f\r ]*$/;

/** Removes leading HTML whitespace (space, tab, LF, FF, CR). */
export function trimHtmlWhitespaceStart(text: string): string {
	return text.replace(LEADING, '');
}

/** Removes trailing HTML whitespace (space, tab, LF, FF, CR). */
export function trimHtmlWhitespaceEnd(text: string): string {
	return text.replace(TRAILING, '');
}

/** Returns whether `text` is a line break between top-level children, which JSX would drop. */
export function isDroppedWhitespace(text: string): boolean {
	return ONLY.test(text) && text.includes('\n');
}
