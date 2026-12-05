import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AstroCookies } from '../../../dist/core/cookies/index.js';
import { mockLogger } from './test-helpers.ts';

describe('astro/src/core/cookies', () => {
	describe('Astro.cookies.set', () => {
		it('Sets a cookie value that can be serialized', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			cookies.set('foo', 'bar');
			let headers = Array.from(cookies.headers());
			assert.equal(headers.length, 1);
			assert.equal(headers[0], 'foo=bar');
		});

		it('Sets a cookie value without encoding when it only contains cookie-safe characters', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			const url = 'http://localhost/path';
			cookies.set('url', url);
			let headers = Array.from(cookies.headers());
			assert.equal(headers.length, 1);
			// cookie-safe values are emitted as-is by default
			assert.equal(headers[0], `url=${url}`);
		});

		it('Sets a cookie value that is URI encoded when it contains unsafe characters', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			const value = 'hello world';
			cookies.set('greeting', value);
			let headers = Array.from(cookies.headers());
			assert.equal(headers.length, 1);
			// values with unsafe characters are URI encoded by default
			assert.equal(headers[0], `greeting=${encodeURIComponent(value)}`);
		});

		it('Sets a cookie value that can be serialized w/ custom encode behavior', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			const url = 'http://localhost/path';
			// set encode option to the identity function
			cookies.set('url', url, { encode: (o) => o });
			let headers = Array.from(cookies.headers());
			assert.equal(headers.length, 1);
			// no longer URI encoded
			assert.equal(headers[0], `url=${url}`);
		});

		it('Can set cookie options', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			cookies.set('foo', 'bar', {
				httpOnly: true,
				path: '/subpath/',
			});
			let headers = Array.from(cookies.headers());
			assert.equal(headers.length, 1);
			assert.equal(headers[0], 'foo=bar; Path=/subpath/; HttpOnly');
		});

		it('Can pass a JavaScript object that will be serialized', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			cookies.set('options', { one: 'two', three: 4 });
			let headers = Array.from(cookies.headers());
			assert.equal(headers.length, 1);
			assert.equal(JSON.parse(decodeURIComponent(headers[0].slice(8))).one, 'two');
		});

		it('Can pass a number', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			cookies.set('one', 2 as any);
			let headers = Array.from(cookies.headers());
			assert.equal(headers.length, 1);
			assert.equal(headers[0], 'one=2');
		});

		it('Can pass a boolean', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			cookies.set('admin', true as any);
			assert.equal(cookies.get('admin')!.boolean(), true);
			let headers = Array.from(cookies.headers());
			assert.equal(headers.length, 1);
			assert.equal(headers[0], 'admin=true');
		});

		it('Can get the value after setting', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			cookies.set('foo', 'bar');
			let r = cookies.get('foo')!;
			assert.equal(r.value, 'bar');
		});

		it('Can get the JavaScript object after setting', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			cookies.set('options', { one: 'two', three: 4 });
			let cook = cookies.get('options')!;
			let value = cook.json();
			assert.equal(typeof value, 'object');
			assert.equal(value.one, 'two');
			assert.equal(typeof value.three, 'number');
			assert.equal(value.three, 4);
		});

		it('Overrides a value in the request', () => {
			let req = new Request('http://example.com/', {
				headers: {
					cookie: 'foo=bar',
				},
			});
			let cookies = new AstroCookies(req, mockLogger);
			assert.equal(cookies.get('foo')!.value, 'bar');

			// Set a new value
			cookies.set('foo', 'baz');
			assert.equal(cookies.get('foo')!.value, 'baz');
		});

		it('Sets the same cookie on different paths, domains, and partitions', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			cookies.set('foo', 'a', { path: '/' });
			cookies.set('foo', 'b', { path: '/admin' });
			cookies.set('foo', 'a2', { path: '/' });
			assert.equal(cookies.get('foo')!.value, 'a2');

			cookies.set('foo', 'p', { path: '/', partitioned: true, secure: true });
			cookies.delete('foo', { domain: 'example.com' });
			assert.deepEqual(Array.from(cookies.headers()), [
				'foo=b; Path=/admin',
				'foo=a2; Path=/',
				'foo=p; Path=/; Secure; Partitioned',
				'foo=deleted; Domain=example.com; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
			]);
			assert.equal(cookies.has('foo'), false);
			assert.equal(cookies.get('foo'), undefined);
		});

		it('Normalizes empty and equivalent domain/path options when deduplicating', () => {
			let req = new Request('http://example.com/');
			let cookies = new AstroCookies(req, mockLogger);
			cookies.set('foo', '1', { domain: '', path: '' });
			cookies.set('foo', '2');
			cookies.set('bar', '1', { domain: '.EXAMPLE.COM' });
			cookies.set('bar', '2', { domain: 'example.com' });
			cookies.delete('baz', { path: '/' });
			cookies.set('baz', 'kept', { domain: 'example.com' });
			cookies.set('qux', 'temp', { path: '/' });
			cookies.delete('qux', { path: '/' });

			assert.deepEqual(Array.from(cookies.headers()), [
				'foo=2',
				'bar=2; Domain=example.com',
				'baz=deleted; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
				'baz=kept; Domain=example.com',
				'qux=deleted; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
			]);
			assert.equal(cookies.get('baz')!.value, 'kept');
			assert.equal(cookies.has('qux'), false);
		});
	});
});
