import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { a11y } from '../../../dist/runtime/client/dev-toolbar/apps/audit/rules/a11y.js';

function createMockElement(localName: string, attributes: Record<string, string> = {}): Element {
	const attrSet = new Set(Object.keys(attributes));
	return {
		localName,
		hasAttribute(name: string) {
			return attrSet.has(name);
		},
		getAttribute(name: string) {
			return attributes[name] ?? null;
		},
	} as unknown as Element;
}

const missingAttributeRule = a11y.find((rule) => rule.code === 'a11y-missing-attribute');
assert.ok(missingAttributeRule, 'Expected the missing-attribute audit rule');
const { match } = missingAttributeRule;
assert.ok(match, 'Expected the missing-attribute audit rule to have a matcher');

describe('dev-toolbar audit: a11y-missing-attribute', () => {
	it('accepts any accessible-name alternative on <object>', async () => {
		assert.equal(await match(createMockElement('object', { title: 'Chart' })), false);
		assert.equal(await match(createMockElement('object', { 'aria-label': 'Chart' })), false);
		assert.equal(
			await match(createMockElement('object', { 'aria-labelledby': 'chart-title' })),
			false,
		);
	});

	it('accepts any accessible-name alternative on <area>', async () => {
		assert.equal(await match(createMockElement('area', { alt: 'Home' })), false);
		assert.equal(await match(createMockElement('area', { 'aria-label': 'Home' })), false);
		assert.equal(
			await match(createMockElement('area', { 'aria-labelledby': 'home-label' })),
			false,
		);
	});

	it('reports <object> and <area> when none of their alternatives are present', async () => {
		const objectEl = createMockElement('object', { data: '/chart.svg' });
		assert.equal(await match(objectEl), true);
		const objectMsg =
			typeof missingAttributeRule.message === 'function'
				? missingAttributeRule.message(objectEl)
				: missingAttributeRule.message;
		assert.match(objectMsg, /title or aria-label or aria-labelledby/);

		const areaEl = createMockElement('area', { href: '/home' });
		assert.equal(await match(areaEl), true);
		const areaMsg =
			typeof missingAttributeRule.message === 'function'
				? missingAttributeRule.message(areaEl)
				: missingAttributeRule.message;
		assert.match(areaMsg, /alt or aria-label or aria-labelledby/);
	});

	it('preserves mandatory attribute checks on other elements', async () => {
		for (const [tag, attr] of [
			['a', 'href'],
			['html', 'lang'],
			['iframe', 'title'],
			['img', 'alt'],
		] as const) {
			assert.equal(
				await match(createMockElement(tag, { [attr]: 'value' })),
				false,
				`${tag} with ${attr} should pass`,
			);
			const missingEl = createMockElement(tag);
			assert.equal(await match(missingEl), true, `${tag} without ${attr} should be reported`);
			const msg =
				typeof missingAttributeRule.message === 'function'
					? missingAttributeRule.message(missingEl)
					: missingAttributeRule.message;
			assert.match(msg, new RegExp(attr));
		}
	});
});
