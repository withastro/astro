import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { a11y } from '../../../dist/runtime/client/dev-toolbar/apps/audit/rules/a11y.js';

function createElement(localName: string, attributes: Record<string, string>) {
	return {
		localName,
		scrollHeight: 0,
		clientHeight: 0,
		scrollWidth: 0,
		clientWidth: 0,
		getAttribute: (name: string) => attributes[name] ?? null,
		hasAttribute: (name: string) => name in attributes,
	} as unknown as Element;
}

describe('a11y-no-noninteractive-tabindex', () => {
	const rule = a11y.find((r) => r.code === 'a11y-no-noninteractive-tabindex')!;

	it('does not report a negative tabindex on a non-interactive element', () => {
		assert.ok(!rule.match!(createElement('main', { tabindex: '-1' })));
	});

	it('reports a non-negative tabindex on a non-interactive element', () => {
		assert.ok(rule.match!(createElement('main', { tabindex: '0' })));
	});
});
