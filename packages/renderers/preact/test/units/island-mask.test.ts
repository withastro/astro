import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { h } from 'preact';
import { useId } from 'preact/hooks';
import { renderToString } from 'preact-render-to-string';
import { withIslandMask } from '../../dist/island-mask.js';

function UseId(_props: Record<string, never>) {
	const first = useId();
	const second = useId();
	return h('p', { 'data-first': first, 'data-second': second });
}

describe('withIslandMask', () => {
	it('prefixes useId values with the island mask id', () => {
		const first = renderToString(withIslandMask(h(UseId, null), 2));
		const second = renderToString(withIslandMask(h(UseId, null), 3));
		assert.equal(first, '<p data-first="P2-0" data-second="P2-1"></p>');
		assert.equal(second, '<p data-first="P3-0" data-second="P3-1"></p>');
	});

	it('supports string mask ids', () => {
		const html = renderToString(withIslandMask(h(UseId, null), 'abc'));
		assert.equal(html, '<p data-first="Pabc-0" data-second="Pabc-1"></p>');
	});
});
