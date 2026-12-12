import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveDevScriptSrc } from '../../../dist/vite-plugin-app/environment.js';

describe('resolveDevScriptSrc', () => {
	it('prefixes the dev server origin when known', () => {
		assert.equal(
			resolveDevScriptSrc('http://localhost:4321/', '/@vite/client'),
			'http://localhost:4321/@vite/client',
		);
		assert.equal(
			resolveDevScriptSrc(
				'http://localhost:4321',
				'/@id/astro/runtime/client/dev-toolbar/entrypoint.js',
			),
			'http://localhost:4321/@id/astro/runtime/client/dev-toolbar/entrypoint.js',
		);
	});

	it('leaves the path root-relative without an origin', () => {
		assert.equal(resolveDevScriptSrc(undefined, '/@vite/client'), '/@vite/client');
	});
});
