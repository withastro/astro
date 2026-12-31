/**
 * Markdoc recognizes nodes in its render tree by a `$$mdtype` key (`"Tag"`, `"Variable"`, ...),
 * and a variable's value is inserted into that tree as-is. Values passed as props to `<Content />`
 * are ordinary data, so a plain object that happens to carry `$$mdtype` must not be mistaken for a
 * Markdoc node and rendered as an element.
 */

const MARKDOC_TYPE_KEY = '$$mdtype';

function isPlainObject(value: object): value is Record<string, unknown> {
	const proto = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
}

/**
 * Returns a copy of `value` in which no plain object has a `$$mdtype` key, so it renders like any
 * other plain object passed as a Markdoc variable.
 *
 * Arrays and plain objects are copied recursively; `value` itself is never modified. Class
 * instances (including `Markdoc.Tag` instances, `Date`, and `Map`) and primitives are returned
 * unchanged. Circular references are preserved in the copy.
 */
export function stripMarkdocTypeMarkers<T>(value: T): T {
	return strip(value, new WeakMap()) as T;
}

function strip(value: unknown, copies: WeakMap<object, unknown>): unknown {
	if (value === null || typeof value !== 'object') return value;

	const existing = copies.get(value);
	if (existing !== undefined) return existing;

	if (Array.isArray(value)) {
		const copy: unknown[] = [];
		copies.set(value, copy);
		for (const item of value) copy.push(strip(item, copies));
		return copy;
	}

	if (!isPlainObject(value)) return value;

	const copy: Record<string, unknown> = Object.create(Object.getPrototypeOf(value));
	copies.set(value, copy);
	for (const [key, item] of Object.entries(value)) {
		if (key === MARKDOC_TYPE_KEY) continue;
		// `defineProperty` keeps an own `__proto__` key (as produced by `JSON.parse`) as data
		// instead of changing the copy's prototype.
		Object.defineProperty(copy, key, {
			value: strip(item, copies),
			enumerable: true,
			writable: true,
			configurable: true,
		});
	}
	return copy;
}
