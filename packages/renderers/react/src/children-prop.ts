const HTML_SPECIAL_CHARS = /[&<>"']/g;
const HTML_ENTITIES: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;',
};

/**
 * Prepares a `children` prop to be rendered in place of the default slot.
 *
 * The default slot is HTML that Astro has already rendered and escaped, but a `children` prop
 * (`<Component children={value} />` or a spread object with a `children` key) is a raw value.
 * A string is escaped so it renders as text, as it would when passed between the tags or when
 * React renders a string child. Other values are returned unchanged.
 */
export function childrenPropToHtml(value: unknown): unknown {
	if (typeof value !== 'string') return value;
	return value.replace(HTML_SPECIAL_CHARS, (char) => HTML_ENTITIES[char]);
}
