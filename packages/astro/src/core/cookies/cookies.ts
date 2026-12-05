import type { SerializeOptions } from 'cookie';
import { parseCookie, stringifySetCookie } from 'cookie';
import { AstroError, AstroErrorData } from '@astrojs/runtime/_internal/core/errors/index.js';
import type { AstroLogger } from '../logger/core.js';

export type AstroCookieSetOptions = Pick<
	SerializeOptions,
	| 'domain'
	| 'path'
	| 'expires'
	| 'maxAge'
	| 'httpOnly'
	| 'sameSite'
	| 'secure'
	| 'encode'
	| 'partitioned'
>;

export interface AstroCookieGetOptions {
	decode?: (value: string) => string;
}

export type AstroCookieDeleteOptions = Omit<AstroCookieSetOptions, 'expires' | 'maxAge' | 'encode'>;

interface AstroCookieInterface {
	value: string;
	json(): Record<string, any>;
	number(): number;
	boolean(): boolean;
}

interface AstroCookiesInterface {
	get(key: string): AstroCookieInterface | undefined;
	has(key: string): boolean;
	set(
		key: string,
		value: string | number | boolean | Record<string, any>,
		options?: AstroCookieSetOptions,
	): void;
	delete(key: string, options?: AstroCookieDeleteOptions): void;
}

const DELETED_EXPIRATION = new Date(0);
const DELETED_VALUE = 'deleted';
const responseSentSymbol = Symbol.for('astro.responseSent');

const identity = (value: string) => value;

/**
 * Outgoing cookie entry: `[name, serializedValue, setCookieHeader, isSetValue]`.
 */
type OutgoingCookie = [string, string, string, boolean];

/**
 * Builds the key that identifies a cookie in the browser's cookie store: name, domain, path,
 * and partition (RFC 6265 §5.3, CHIPS). Domains are compared case-insensitively and without a
 * leading dot, matching how browsers interpret the `Domain` attribute.
 */
function getOutgoingKey(name: string, options: AstroCookieDeleteOptions | undefined): string {
	const domain = options?.domain?.toLowerCase().replace(/^\./, '') || '';
	const path = options?.path || '';
	return JSON.stringify([name, domain, path, !!options?.partitioned]);
}

class AstroCookie implements AstroCookieInterface {
	public value: string;
	constructor(value: string) {
		this.value = value;
	}
	json() {
		if (this.value === undefined) {
			throw new Error(`Cannot convert undefined to an object.`);
		}
		return JSON.parse(this.value);
	}
	number() {
		return Number(this.value);
	}
	boolean() {
		if (this.value === 'false') return false;
		if (this.value === '0') return false;
		return Boolean(this.value);
	}
}

class AstroCookies implements AstroCookiesInterface {
	#request: Request;
	#requestValues: Record<string, string | undefined> | null;
	#outgoing: Map<string, OutgoingCookie> | null;
	#consumed: boolean;
	#logger: Pick<AstroLogger, 'warn'>;
	constructor(request: Request, logger: Pick<AstroLogger, 'warn'>) {
		this.#request = request;
		this.#requestValues = null;
		this.#outgoing = null;
		this.#consumed = false;
		this.#logger = logger;
	}

	/**
	 * Astro.cookies.delete(key) is used to delete a cookie. Using this method will result
	 * in a Set-Cookie header added to the response.
	 * @param key The cookie to delete
	 * @param options Options related to this deletion, such as the path of the cookie.
	 */
	delete(key: string, options?: AstroCookieDeleteOptions): void {
		// Set-Cookie: token=deleted; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT
		this.#setOutgoing(getOutgoingKey(key, options), [
			key,
			DELETED_VALUE,
			stringifySetCookie({
				...options,
				name: key,
				value: DELETED_VALUE,
				expires: DELETED_EXPIRATION,
				// Unset `maxAge` to ensure that `expires` takes precedence.
				maxAge: undefined,
			}),
			false,
		]);
	}

	/**
	 * Astro.cookies.get(key) is used to get a cookie value. The cookie value is read from the
	 * request. If you have set a cookie via Astro.cookies.set(key, value), the value will be taken
	 * from that set call, overriding any values already part of the request.
	 * @param key The cookie to get.
	 * @returns An object containing the cookie value as well as convenience methods for converting its value.
	 */
	get(
		key: string,
		options: AstroCookieGetOptions | undefined = undefined,
	): AstroCookie | undefined {
		// Check for outgoing Set-Cookie values first
		const outgoing = this.#getLatestOutgoing(key);
		if (outgoing) {
			let [, serializedValue, , isSetValue] = outgoing;
			if (isSetValue) {
				return new AstroCookie(serializedValue);
			} else {
				return undefined;
			}
		}
		// decodeURIComponent is the default decode function for cookies
		const decode = options?.decode ?? decodeURIComponent;

		const values = this.#ensureParsed();
		if (key in values) {
			const value = values[key];
			if (value !== undefined) {
				let decodedValue: string;
				try {
					decodedValue = decode(value);
				} catch (_error) {
					// If decoding fails (e.g., invalid URI sequences), use the original value
					// This aligns with the behavior of the `cookie` package
					decodedValue = value;
				}
				return new AstroCookie(decodedValue);
			}
		}
	}

	/**
	 * Astro.cookies.has(key) returns a boolean indicating whether this cookie is either
	 * part of the initial request or set via Astro.cookies.set(key)
	 * @param key The cookie to check for.
	 * @param _options This parameter is no longer used.
	 * @returns
	 */
	has(key: string, _options?: AstroCookieGetOptions): boolean {
		const outgoing = this.#getLatestOutgoing(key);
		if (outgoing) {
			return outgoing[3];
		}
		const values = this.#ensureParsed();
		return values[key] !== undefined;
	}

	/**
	 * Astro.cookies.set(key, value) is used to set a cookie's value. If provided
	 * an object it will be stringified via JSON.stringify(value). Additionally you
	 * can provide options customizing how this cookie will be set, such as setting httpOnly
	 * in order to prevent the cookie from being read in client-side JavaScript.
	 * @param key The name of the cookie to set.
	 * @param value A value, either a string or other primitive or an object.
	 * @param options Options for the cookie, such as the path and security settings.
	 */
	set(key: string, value: string | Record<string, any>, options?: AstroCookieSetOptions): void {
		if (this.#consumed) {
			this.#logger.warn(
				'SKIP_FORMAT',
				'Astro.cookies.set() was called after the cookies had already been sent to the browser.\n' +
					'This may have happened if this method was called in an imported component.\n' +
					'Please make sure that Astro.cookies.set() is only called in the frontmatter of the main page.',
			);
		}
		let serializedValue: string;
		if (typeof value === 'string') {
			serializedValue = value;
		} else {
			// Support stringifying JSON objects for convenience. First check that this is
			// a plain object and if it is, stringify. If not, allow support for toString() overrides.
			let toStringValue = value.toString();
			if (toStringValue === Object.prototype.toString.call(value)) {
				serializedValue = JSON.stringify(value);
			} else {
				serializedValue = toStringValue;
			}
		}

		const { encode, ...attributes } = options ?? {};

		this.#setOutgoing(getOutgoingKey(key, attributes), [
			key,
			serializedValue,
			stringifySetCookie(
				{
					...attributes,
					name: key,
					value: serializedValue,
				},
				{ encode },
			),
			true,
		]);

		if ((this.#request as any)[responseSentSymbol]) {
			throw new AstroError({
				...AstroErrorData.ResponseSentError,
			});
		}
	}

	/**
	 * Merges a new AstroCookies instance into the current instance. Any new cookies
	 * will be added to the current instance, overwriting any existing cookies with the same name,
	 * domain, path, and partition.
	 */
	merge(cookies: AstroCookies) {
		// Pages merge the cookies attached to their response, which are often this same instance.
		// `#setOutgoing` re-inserts entries, so iterating our own map would never terminate.
		if (cookies === this) return;
		const outgoing = cookies.#outgoing;
		if (outgoing) {
			for (const [key, value] of outgoing) {
				this.#setOutgoing(key, value);
			}
		}
	}

	/**
	 * Astro.cookies.header() returns an iterator for the cookies that have previously
	 * been set by either Astro.cookies.set() or Astro.cookies.delete().
	 * This method is primarily used by adapters to set the header on outgoing responses.
	 * @returns
	 */
	*headers(): Generator<string, void, unknown> {
		if (this.#outgoing == null) return;
		for (const [, value] of this.#outgoing) {
			yield value[2];
		}
	}

	/**
	 * Marks the cookies as consumed and returns the header values.
	 * After consumption, any subsequent `set()` calls will warn.
	 */
	consume(): Generator<string, void, unknown> {
		this.#consumed = true;
		return this.headers();
	}

	/**
	 * @deprecated Use the instance method `cookies.consume()` instead.
	 * Kept for backward compatibility with adapters.
	 */
	static consume(cookies: AstroCookies): Generator<string, void, unknown> {
		return cookies.consume();
	}

	#ensureParsed(): Record<string, string | undefined> {
		if (!this.#requestValues) {
			this.#parse();
		}
		if (!this.#requestValues) {
			this.#requestValues = Object.create(null) as Record<string, string | undefined>;
		}
		return this.#requestValues;
	}

	#ensureOutgoingMap(): Map<string, OutgoingCookie> {
		if (!this.#outgoing) {
			this.#outgoing = new Map();
		}
		return this.#outgoing;
	}

	#setOutgoing(key: string, value: OutgoingCookie) {
		const outgoing = this.#ensureOutgoingMap();
		// Re-insert so that map order reflects the most recent write, which `#getLatestOutgoing` relies on.
		outgoing.delete(key);
		outgoing.set(key, value);
	}

	/**
	 * Returns the most recently set or deleted outgoing cookie with the given name, regardless of
	 * its domain, path, or partition.
	 */
	#getLatestOutgoing(name: string): OutgoingCookie | undefined {
		if (!this.#outgoing) return undefined;
		let latest: OutgoingCookie | undefined;
		for (const value of this.#outgoing.values()) {
			if (value[0] === name) latest = value;
		}
		return latest;
	}

	#parse() {
		const raw = this.#request.headers.get('cookie');
		if (!raw) {
			return;
		}
		// Pass identity function for decoding so it doesn't use the default.
		// We'll do the actual decoding when we read the value.
		this.#requestValues = parseCookie(raw, { decode: identity });
	}
}

export { AstroCookies };
