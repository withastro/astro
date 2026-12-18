import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getAssetsPrefix } from '../../../dist/assets/utils/getAssetsPrefix.js';
import { etag } from '../../../dist/assets/utils/etag.js';
import { deterministicString } from '../../../dist/assets/utils/deterministic-string.js';
import { getOrigQueryParams } from '../../../dist/assets/utils/queryParams.js';
import { createPlaceholderURL, stringifyPlaceholderURL } from '../../../dist/assets/utils/url.js';
import { isESMImportedImage, isRemoteImage } from '../../../dist/assets/utils/imageKind.js';
import { propsToFilename } from '../../../dist/assets/utils/hash.js';
import { dropAttributes } from '../../../dist/assets/runtime.js';
import { generateImageStylesCSS } from '../../../dist/assets/utils/generateImageStylesCSS.js';

// #region getAssetsPrefix
describe('getAssetsPrefix', () => {
	it('returns empty string when no prefix configured', () => {
		assert.equal(getAssetsPrefix('.css', undefined), '');
	});

	it('returns the string prefix directly', () => {
		assert.equal(getAssetsPrefix('.css', 'https://cdn.example.com'), 'https://cdn.example.com');
	});

	it('returns per-type prefix for matching extension', () => {
		const prefix = {
			js: 'https://js.cdn.com',
			css: 'https://css.cdn.com',
			fallback: 'https://cdn.com',
		};
		assert.equal(getAssetsPrefix('.css', prefix), 'https://css.cdn.com');
		assert.equal(getAssetsPrefix('.js', prefix), 'https://js.cdn.com');
	});

	it('returns fallback for unknown extension', () => {
		const prefix = { js: 'https://js.cdn.com', fallback: 'https://cdn.com' };
		assert.equal(getAssetsPrefix('.webp', prefix), 'https://cdn.com');
	});

	it('strips leading dot from extension when looking up', () => {
		const prefix = { mjs: 'https://mjs.cdn.com', fallback: 'https://cdn.com' };
		assert.equal(getAssetsPrefix('.mjs', prefix), 'https://mjs.cdn.com');
	});
});
// #endregion

// #region etag
describe('etag', () => {
	it('returns a deterministic hash for the same input', () => {
		const a = etag('hello world');
		const b = etag('hello world');
		assert.equal(a, b);
	});

	it('returns different hashes for different inputs', () => {
		assert.notEqual(etag('hello'), etag('world'));
	});

	it('wraps in double quotes by default (strong etag)', () => {
		const result = etag('test');
		assert.ok(result.startsWith('"'));
		assert.ok(result.endsWith('"'));
	});

	it('wraps with W/ prefix for weak etags', () => {
		const result = etag('test', true);
		assert.ok(result.startsWith('W/"'));
		assert.ok(result.endsWith('"'));
	});

	it('produces different output for strong vs weak', () => {
		assert.notEqual(etag('test', false), etag('test', true));
	});
});
// #endregion

// #region deterministicString
describe('deterministicString', () => {
	it('orders object keys deterministically', () => {
		const a = deterministicString({ b: 2, a: 1 });
		const b = deterministicString({ a: 1, b: 2 });
		assert.equal(a, b);
	});

	it('handles nested objects', () => {
		const result = deterministicString({ outer: { z: 1, a: 2 } });
		assert.ok(result.includes('"a"'));
		assert.ok(result.includes('"z"'));
	});

	it('handles strings', () => {
		assert.equal(deterministicString('hello'), '"hello"');
	});

	it('handles numbers', () => {
		assert.equal(deterministicString(42), '42');
	});

	it('handles booleans', () => {
		assert.equal(deterministicString(true), 'true');
		assert.equal(deterministicString(false), 'false');
	});

	it('handles null and undefined', () => {
		assert.equal(deterministicString(null), 'null');
		assert.equal(deterministicString(undefined), 'undefined');
	});

	it('handles arrays', () => {
		const result = deterministicString([1, 'two', 3]);
		assert.ok(result.includes('Array'));
	});

	it('handles Date objects', () => {
		const d = new Date('2024-01-01T00:00:00Z');
		const result = deterministicString(d);
		assert.ok(result.includes('Date'));
		assert.ok(result.includes(String(d.getTime())));
	});

	it('handles Map', () => {
		const m = new Map<string, number>([
			['b', 2],
			['a', 1],
		]);
		const result = deterministicString(m);
		assert.ok(result.includes('Map'));
	});

	it('handles Set', () => {
		const s = new Set([3, 1, 2]);
		const result = deterministicString(s);
		assert.ok(result.includes('Set'));
	});

	it('handles RegExp', () => {
		const result = deterministicString(/foo/gi);
		assert.ok(result.includes('RegExp'));
		assert.ok(result.includes('foo'));
	});

	it('handles bigint', () => {
		assert.equal(deterministicString(BigInt(42)), '42n');
	});
});
// #endregion

// #region getOrigQueryParams
describe('getOrigQueryParams', () => {
	it('returns parsed width, height, format when all present', () => {
		const params = new URLSearchParams('origWidth=800&origHeight=600&origFormat=png');
		const result = getOrigQueryParams(params);
		assert.deepEqual(result, { width: 800, height: 600, format: 'png' });
	});

	it('returns undefined when width is missing', () => {
		const params = new URLSearchParams('origHeight=600&origFormat=png');
		assert.equal(getOrigQueryParams(params), undefined);
	});

	it('returns undefined when height is missing', () => {
		const params = new URLSearchParams('origWidth=800&origFormat=png');
		assert.equal(getOrigQueryParams(params), undefined);
	});

	it('returns undefined when format is missing', () => {
		const params = new URLSearchParams('origWidth=800&origHeight=600');
		assert.equal(getOrigQueryParams(params), undefined);
	});

	it('returns undefined for empty params', () => {
		assert.equal(getOrigQueryParams(new URLSearchParams()), undefined);
	});
});
// #endregion

// #region createPlaceholderURL / stringifyPlaceholderURL
describe('placeholder URL utilities', () => {
	it('createPlaceholderURL creates URL from relative path', () => {
		const url = createPlaceholderURL('/images/photo.jpg');
		assert.ok(url instanceof URL);
		assert.equal(url.pathname, '/images/photo.jpg');
	});

	it('createPlaceholderURL preserves query params', () => {
		const url = createPlaceholderURL('/img.jpg?w=100');
		assert.equal(url.searchParams.get('w'), '100');
	});

	it('stringifyPlaceholderURL removes placeholder base', () => {
		const url = createPlaceholderURL('/images/photo.jpg');
		const str = stringifyPlaceholderURL(url);
		assert.equal(str, '/images/photo.jpg');
		assert.ok(!str.includes('astro://'));
	});

	it('roundtrips path with query and hash', () => {
		const url = createPlaceholderURL('/img.jpg?w=100#frag');
		const str = stringifyPlaceholderURL(url);
		assert.equal(str, '/img.jpg?w=100#frag');
	});
});
// #endregion

// #region isESMImportedImage / isRemoteImage
describe('image kind detection', () => {
	it('isESMImportedImage returns true for objects', () => {
		assert.equal(
			isESMImportedImage({ src: '/img.jpg', width: 100, height: 100, format: 'jpg' }),
			true,
		);
	});

	it('isESMImportedImage returns false for strings', () => {
		assert.equal(isESMImportedImage('https://example.com/img.jpg'), false);
	});

	it('isRemoteImage returns true for strings', () => {
		assert.equal(isRemoteImage('https://example.com/img.jpg'), true);
	});

	it('isRemoteImage returns false for objects', () => {
		assert.equal(isRemoteImage({ src: '/img.jpg', width: 100, height: 100, format: 'jpg' }), false);
	});
});
// #endregion

// #region propsToFilename
describe('propsToFilename', () => {
	it('strips invalid filesystem characters from the filename', () => {
		// '#' is in INVALID_CHAR_REGEX and must be replaced with '_'.
		const result = propsToFilename(
			'https://example.com/c#.png',
			{ src: 'https://example.com/c#.png' },
			'hash1234',
		);
		assert.equal(result, '/c__hash1234.png');
	});

	it('decodes once before sanitizing (matches the special-chars regression case)', () => {
		// %2523 -> decodeURIComponent -> %23 -> regex replaces '%' with '_' -> "_23".
		// The literal digits "2" and "3" are not in the invalid set, so they survive.
		const result = propsToFilename(
			'https://example.com/c%2523.png',
			{ src: 'https://example.com/c%2523.png' },
			'hash1234',
		);
		assert.equal(result, '/c_23_hash1234.png');
	});

	const malformedNames = [
		['https://example.com/100%.png', '/100__hash1234.png'],
		['https://example.com/a%20b%zz.png', '/a b_zz_hash1234.png'],
		['https://example.com/%C3.png', '/_C3_hash1234.png'],
		['https://example.com/caf%C3%A9%C3.png', '/café_C3_hash1234.png'],
	];

	for (const [src, expected] of malformedNames) {
		it(`handles the malformed percent-encoding in \`${src}\``, () => {
			assert.equal(propsToFilename(src, { src }, 'hash1234'), expected);
		});
	}

	it('handles a literal `%` in the path of an imported image', () => {
		const src = { src: '/src/assets/100%.png', width: 1, height: 1, format: 'png' as const };
		const result = propsToFilename(src.src, { src }, 'hash1234');
		assert.equal(result, '/src/assets/100__hash1234.png');
	});

	it('preserves safe filename characters', () => {
		const result = propsToFilename(
			'https://example.com/normal-name.png',
			{ src: 'https://example.com/normal-name.png' },
			'hash1234',
		);
		assert.equal(result, '/normal-name_hash1234.png');
	});

	it('uses transform.format when provided as the output extension', () => {
		const result = propsToFilename(
			'https://example.com/photo.jpg',
			{ src: 'https://example.com/photo.jpg', format: 'webp' },
			'hash1234',
		);
		assert.equal(result, '/photo_hash1234.webp');
	});

	it('falls back to the source extension when transform.format is not set', () => {
		const result = propsToFilename(
			'https://example.com/photo.png',
			{ src: 'https://example.com/photo.png' },
			'hash1234',
		);
		assert.equal(result, '/photo_hash1234.png');
	});

	it('hashes the filename for data: URIs instead of sanitizing', () => {
		const dataUri =
			'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
		const result = propsToFilename(dataUri, { src: dataUri, format: 'png' }, 'hash1234');
		// data: URIs short-circuit the sanitization branch and use shorthash on the full URI,
		// so the raw base64 payload never appears in the output filename.
		assert.equal(result, '/Elmwa_hash1234.png');
	});

	it('truncates long filenames so the name plus a .json suffix fits in 255 bytes', () => {
		const src = `https://example.com/${'a'.repeat(241)}.png`;
		const result = propsToFilename(src, { src, format: 'webp' }, 'ZA1w2O');
		const name = result.slice(1);
		assert.equal(Buffer.byteLength(`${name}.json`), 255);
		assert.ok(name.endsWith('_ZA1w2O.webp'));
		assert.ok(name.startsWith('aaaa'));
	});

	it('truncates long multibyte filenames without splitting characters', () => {
		const src = `https://example.com/${encodeURIComponent('画'.repeat(100))}.png`;
		const result = propsToFilename(src, { src, format: 'webp' }, 'hash1234');
		const name = result.slice(1);
		assert.ok(Buffer.byteLength(`${name}.json`) <= 255);
		assert.match(name, /^画+_hash1234\.webp$/);
	});
});
// #endregion

// #region generateImageStylesCSS

describe('generateImageStylesCSS', () => {
	it('includes base layout rules', () => {
		const css = generateImageStylesCSS();
		assert.ok(css.includes('[data-astro-image]'));
		assert.ok(css.includes('height: auto'));
		assert.ok(css.includes('[data-astro-image="full-width"]'));
		assert.ok(css.includes('width: 100%'));
		assert.ok(css.includes('[data-astro-image="constrained"]'));
		assert.ok(css.includes('max-width: 100%'));
	});

	it('includes fit rules for all cssFitValues', () => {
		const css = generateImageStylesCSS();
		for (const fit of ['fill', 'contain', 'cover', 'scale-down']) {
			assert.ok(css.includes(`[data-astro-image-fit="${fit}"]`), `missing rule for fit="${fit}"`);
			assert.ok(css.includes(`object-fit: ${fit}`), `missing object-fit: ${fit}`);
		}
	});

	it('includes default fit fallback when configured', () => {
		const css = generateImageStylesCSS('cover');
		assert.ok(css.includes(':where([data-astro-image]:not([data-astro-image-fit]))'));
		assert.ok(css.includes('object-fit: cover'));
	});

	it('does not include default fit fallback when not configured', () => {
		const css = generateImageStylesCSS();
		assert.ok(!css.includes(':where([data-astro-image]:not([data-astro-image-fit]))'));
	});

	it('emits position rules for single-keyword values', () => {
		const css = generateImageStylesCSS();
		for (const pos of ['top', 'bottom', 'left', 'right', 'center']) {
			assert.ok(css.includes(`[data-astro-image-pos="${pos}"]`), `missing rule for pos="${pos}"`);
			assert.ok(css.includes(`object-position: ${pos}`), `missing object-position: ${pos}`);
		}
	});

	it('emits position rules for two-keyword combinations', () => {
		const css = generateImageStylesCSS();
		// Every two-keyword <position> must use one keyword per axis. `center` can
		// pair with a keyword from either axis, so all 16 ordered pairs below are
		// valid, in both keyword orders.
		const vertical = ['top', 'bottom'];
		const horizontal = ['left', 'right'];
		for (const v of [...vertical, 'center']) {
			for (const h of [...horizontal, 'center']) {
				if (v === 'center' && h === 'center') continue;
				for (const [a, b] of [
					[v, h],
					[h, v],
				]) {
					const dataAttr = `${a}-${b}`;
					assert.ok(
						css.includes(`[data-astro-image-pos="${dataAttr}"]`),
						`missing rule for pos="${dataAttr}"`,
					);
					assert.ok(
						css.includes(`object-position: ${a} ${b}`),
						`missing object-position: ${a} ${b}`,
					);
				}
			}
		}
	});

	it('does not emit duplicate single-keyword combinations (e.g. top-top)', () => {
		const css = generateImageStylesCSS();
		assert.ok(!css.includes('[data-astro-image-pos="top-top"]'));
		assert.ok(!css.includes('[data-astro-image-pos="center-center"]'));
	});

	it('does not emit invalid same-axis position pairs', () => {
		const css = generateImageStylesCSS();
		// Two-keyword <position> values must use one keyword per axis, so
		// same-axis pairs are invalid and must not be emitted.
		for (const [a, b] of [
			['top', 'bottom'],
			['bottom', 'top'],
			['left', 'right'],
			['right', 'left'],
		]) {
			const dataAttr = `${a}-${b}`;
			assert.ok(
				!css.includes(`[data-astro-image-pos="${dataAttr}"]`),
				`${dataAttr} is invalid (same axis)`,
			);
			assert.ok(
				!css.includes(`object-position: ${a} ${b}`),
				`object-position: ${a} ${b} is invalid (same axis)`,
			);
		}
	});

	it('includes default position fallback when configured', () => {
		const css = generateImageStylesCSS(undefined, 'center');
		assert.ok(css.includes(':where([data-astro-image]:not([data-astro-image-pos]))'));
		assert.ok(css.includes('object-position: center'));
	});

	it('does not include default position fallback when not configured', () => {
		const css = generateImageStylesCSS();
		assert.ok(!css.includes(':where([data-astro-image]:not([data-astro-image-pos]))'));
	});

	it('wraps output in @layer so user layer styles can override', () => {
		const css = generateImageStylesCSS();
		assert.ok(css.startsWith('@layer astro.images {'), 'should start with @layer astro.images');
		assert.ok(css.endsWith('}'), 'should end with closing brace');
	});
});
// #endregion

// #region dropAttributes
describe('dropAttributes', () => {
	it('removes xmlns, xmlns:xlink, and version', () => {
		const attrs = {
			xmlns: 'http://www.w3.org/2000/svg',
			'xmlns:xlink': 'http://www.w3.org/1999/xlink',
			version: '1.1',
			viewBox: '0 0 100 100',
			fill: 'red',
		};
		const result = dropAttributes(attrs);
		assert.equal(result.xmlns, undefined);
		assert.equal(result['xmlns:xlink'], undefined);
		assert.equal(result.version, undefined);
	});

	it('preserves other attributes', () => {
		const attrs = {
			xmlns: 'http://www.w3.org/2000/svg',
			viewBox: '0 0 100 100',
			fill: 'red',
			class: 'icon',
		};
		const result = dropAttributes(attrs);
		assert.equal(result.viewBox, '0 0 100 100');
		assert.equal(result.fill, 'red');
		assert.equal(result.class, 'icon');
	});

	it('handles empty object', () => {
		const result = dropAttributes({});
		assert.deepEqual(result, {});
	});

	it('handles object without any droppable attributes', () => {
		const attrs = { viewBox: '0 0 50 50', fill: 'blue' };
		const result = dropAttributes(attrs);
		assert.deepEqual(result, { viewBox: '0 0 50 50', fill: 'blue' });
	});

	it('mutates and returns the same object', () => {
		const attrs = { xmlns: 'test', fill: 'red' };
		const result = dropAttributes(attrs);
		assert.equal(result, attrs);
	});
});
// #endregion
