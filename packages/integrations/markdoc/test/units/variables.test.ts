import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Markdoc from '@markdoc/markdoc';
import { stripMarkdocTypeMarkers } from '../../dist/variables.js';

describe('stripMarkdocTypeMarkers', () => {
	it('removes `$$mdtype` from nested plain objects and arrays', () => {
		const input = JSON.parse(
			'{"user":{"name":{"$$mdtype":"Tag","name":"img","attributes":{},"children":[]}},"list":[{"$$mdtype":"Variable","path":["x"]}]}',
		);
		const result = stripMarkdocTypeMarkers(input);
		assert.deepEqual(result, {
			user: { name: { name: 'img', attributes: {}, children: [] } },
			list: [{ path: ['x'] }],
		});
		assert.equal(Markdoc.Tag.isTag(result.user.name), false);
	});

	it('does not modify the input', () => {
		const input = { name: { $$mdtype: 'Tag', name: 'img' } };
		stripMarkdocTypeMarkers(input);
		assert.equal(input.name.$$mdtype, 'Tag');
	});

	it('keeps class instances, including Markdoc tags, unchanged', () => {
		const tag = new Markdoc.Tag('span', {}, ['hi']);
		const date = new Date(0);
		const result = stripMarkdocTypeMarkers({ tag, date });
		assert.equal(result.tag, tag);
		assert.equal(result.date, date);
	});

	it('keeps an own `__proto__` key as data', () => {
		const input = JSON.parse('{"__proto__":{"polluted":true}}');
		const result = stripMarkdocTypeMarkers(input);
		assert.equal(Object.getPrototypeOf(result), Object.prototype);
		assert.deepEqual(Object.getOwnPropertyDescriptor(result, '__proto__')?.value, {
			polluted: true,
		});
	});

	it('preserves circular references', () => {
		const input: Record<string, unknown> = { $$mdtype: 'Tag' };
		input.self = input;
		const result = stripMarkdocTypeMarkers(input);
		assert.equal(result.self, result);
		assert.equal('$$mdtype' in result, false);
	});
});
