import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AstroCookies } from '../../../dist/core/cookies/index.js';
import { mockLogger } from './test-helpers.ts';

const req = () => new Request('http://example.com/');

describe('Astro.cookies scoping by name, domain, path, and partition', () => {
	it('emits a header per path when deleting the same cookie name', () => {
		const cookies = new AstroCookies(req(), mockLogger);
		cookies.delete('session', { path: '/' });
		cookies.delete('session', { path: '/admin' });

		const headers = Array.from(cookies.headers());
		assert.equal(headers.length, 2);
		assert.match(headers[0], /^session=deleted; Path=\/;/);
		assert.match(headers[1], /^session=deleted; Path=\/admin;/);
	});

	it('emits a header per domain for the same cookie name', () => {
		const cookies = new AstroCookies(req(), mockLogger);
		cookies.delete('pref');
		cookies.set('pref', 'dark', { domain: 'example.com' });

		const headers = Array.from(cookies.headers());
		assert.equal(headers.length, 2);
		assert.match(headers[0], /^pref=deleted;/);
		assert.equal(headers[1], 'pref=dark; Domain=example.com');
	});

	it('emits separate headers for partitioned and unpartitioned cookies', () => {
		const cookies = new AstroCookies(req(), mockLogger);
		cookies.set('p', 'a', { path: '/' });
		cookies.set('p', 'b', { path: '/', partitioned: true, secure: true });

		const headers = Array.from(cookies.headers());
		assert.equal(headers.length, 2);
	});

	it('deduplicates equivalent domains', () => {
		const cookies = new AstroCookies(req(), mockLogger);
		cookies.set('foo', 'a', { domain: '.example.com' });
		cookies.set('foo', 'b', { domain: 'EXAMPLE.COM' });
		cookies.set('bar', 'a', { domain: '' });
		cookies.set('bar', 'b');

		const headers = Array.from(cookies.headers());
		assert.deepEqual(headers, ['foo=b; Domain=EXAMPLE.COM', 'bar=b']);
	});

	it('get() and has() reflect the most recent call for a name', () => {
		const cookies = new AstroCookies(req(), mockLogger);
		cookies.set('foo', 'a', { path: '/' });
		cookies.delete('foo', { path: '/admin' });
		assert.equal(cookies.get('foo'), undefined);
		assert.equal(cookies.has('foo'), false);

		cookies.set('foo', 'b', { path: '/' });
		assert.equal(cookies.get('foo')!.value, 'b');
		assert.equal(cookies.has('foo'), true);
	});

	it('merge() keeps cookies with the same name but different paths', () => {
		const source = new AstroCookies(req(), mockLogger);
		source.set('foo', 'admin', { path: '/admin' });

		const target = new AstroCookies(req(), mockLogger);
		target.set('foo', 'root', { path: '/' });
		target.merge(source);

		const headers = Array.from(target.headers());
		assert.equal(headers.length, 2);
		assert.equal(target.get('foo')!.value, 'admin');
	});

	it('merge() with itself is a no-op', () => {
		const cookies = new AstroCookies(req(), mockLogger);
		cookies.set('foo', 'a');
		cookies.merge(cookies);

		assert.deepEqual(Array.from(cookies.headers()), ['foo=a']);
	});
});
