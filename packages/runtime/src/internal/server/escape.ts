import { isRenderInstruction } from './render/instruction.js';
import { streamAsyncIterator } from './util.js';

const ESCAPABLE = /[&<>'"]/g;

function entityFor(code: number): string {
	switch (code) {
		case 38:
			return '&amp;';
		case 60:
			return '&lt;';
		case 62:
			return '&gt;';
		case 39:
			return '&#39;';
		default:
			return '&quot;';
	}
}

export function escapeHTML(value: string): string {
	ESCAPABLE.lastIndex = 0;
	if (!ESCAPABLE.test(value)) return value;
	let output = '';
	let last = 0;
	do {
		const index = ESCAPABLE.lastIndex - 1;
		if (last !== index) output += value.slice(last, index);
		output += entityFor(value.charCodeAt(index));
		last = index + 1;
	} while (ESCAPABLE.test(value));
	return last === value.length ? output : output + value.slice(last);
}

/**
 * Serializes a value to a JSON string that is safe to embed inside a `<script>` tag.
 * All `<` characters are escaped to `\u003c` so the browser's HTML parser cannot be
 * tricked into closing the script block early via `</script>` variants (case-insensitive,
 * whitespace, or self-closing forms) or `<!--` comment injection.
 * @see https://mathiasbynens.be/notes/etago
 */
export function stringifyForScript(value: any): string {
	return JSON.stringify(value)?.replace(/</g, '\\u003c');
}

/** Escapes CSS text so it can be embedded inside a `<style>` tag. */
export function escapeStyleText(value: string): string {
	return value.replaceAll('<', '\\3C ');
}

export class HTMLBytes extends Uint8Array {}

// TypeScript won't let us define this in the class body so have to do it
// this way. Boo.
Object.defineProperty(HTMLBytes.prototype, Symbol.toStringTag, {
	get() {
		return 'HTMLBytes';
	},
});

const htmlStringSymbol = Symbol.for('astro:html-string');

/**
 * A "blessed" extension of String that tells Astro that the string
 * has already been escaped. This helps prevent double-escaping of HTML.
 */
export class HTMLString extends String {}

Object.defineProperty(HTMLString.prototype, htmlStringSymbol, { value: true });

type BlessedType = string | HTMLBytes;

/**
 * markHTMLString marks a string as raw or "already escaped" by returning
 * a `HTMLString` instance. This is meant for internal use, and should not
 * be returned through any public JS API.
 */
export const markHTMLString = (value: any) => {
	// If value is already marked as an HTML string, there is nothing to do.
	if (isHTMLString(value)) {
		return value;
	}
	// Cast to `HTMLString` to mark the string as valid HTML. Any HTML escaping
	// and sanitization should have already happened to the `value` argument.
	// NOTE: `unknown as string` is necessary for TypeScript to treat this as `string`
	if (typeof value === 'string') {
		return new HTMLString(value) as unknown as string;
	}
	// Return all other values (`number`, `null`, `undefined`) as-is.
	// The compiler will recursively stringify these correctly at a later stage.
	return value;
};

export function isHTMLString(value: any): value is HTMLString {
	return typeof value === 'object' && value !== null && value[htmlStringSymbol] === true;
}

function markHTMLBytes(bytes: Uint8Array) {
	return new HTMLBytes(bytes);
}

export function isHTMLBytes(value: any): value is HTMLBytes {
	return Object.prototype.toString.call(value) === '[object HTMLBytes]';
}

function hasGetReader(obj: unknown): obj is ReadableStream {
	return typeof (obj as any).getReader === 'function';
}

async function* unescapeChunksAsync(iterable: ReadableStream | string): any {
	if (hasGetReader(iterable)) {
		for await (const chunk of streamAsyncIterator(iterable)) {
			yield unescapeHTML(chunk as BlessedType);
		}
	} else {
		for await (const chunk of iterable) {
			yield unescapeHTML(chunk as BlessedType);
		}
	}
}

function* unescapeChunks(iterable: Iterable<any>): any {
	for (const chunk of iterable) {
		yield unescapeHTML(chunk);
	}
}

export function unescapeHTML(
	str: any,
):
	| BlessedType
	| Promise<BlessedType | AsyncGenerator<BlessedType, void, unknown>>
	| AsyncGenerator<BlessedType, void, unknown> {
	if (!!str && typeof str === 'object') {
		if (str instanceof Uint8Array) {
			return markHTMLBytes(str);
		}
		// If a response, stream out the chunks
		else if (str instanceof Response && str.body) {
			const body = str.body;
			return unescapeChunksAsync(body);
		}
		// If a promise, await the result and mark that.
		else if (typeof str.then === 'function') {
			return Promise.resolve(str).then((value) => {
				return unescapeHTML(value);
			});
		} else if (str[Symbol.for('astro:slot-string')]) {
			return str;
		} else if (Symbol.iterator in str) {
			return unescapeChunks(str);
		} else if (Symbol.asyncIterator in str || hasGetReader(str)) {
			return unescapeChunksAsync(str);
		} else if (
			!isHTMLString(str) &&
			!isRenderInstruction(str) &&
			typeof str.render !== 'function' &&
			!ArrayBuffer.isView(str) &&
			!(str instanceof Response)
		) {
			// `set:html` opts into raw HTML, so other objects (e.g. a unified `VFile` or a DOM
			// element) render their string form unescaped. `renderChild` escapes these objects
			// when they appear as plain expressions. See #18990.
			return markHTMLString(String(str));
		}
	}
	return markHTMLString(str);
}
