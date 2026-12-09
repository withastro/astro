import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stringifyLargeString } from '../../../dist/content/vite-plugin-content-virtual-mod.js';

describe('Content Layer - stringifyLargeString', () => {
	it('matches JSON.stringify when the string fits in one slice', () => {
		const str = '{"a":"b\\n\\"c\\""}';
		assert.equal(stringifyLargeString(str), JSON.stringify(str));
	});

	it('matches JSON.stringify when split across slices', () => {
		const str = `{"text":"quote \\" backslash \\\\ tab\t newline\n हिन्दी 好 \u0001 end"}`;
		for (const sliceLength of [2, 3, 5, 7, 16]) {
			assert.equal(stringifyLargeString(str, sliceLength), JSON.stringify(str));
		}
	});

	it('does not split surrogate pairs at slice boundaries', () => {
		const str = 'a😀b😀😀c';
		for (const sliceLength of [2, 3, 4]) {
			const result = stringifyLargeString(str, sliceLength);
			assert.equal(result, JSON.stringify(str));
			assert.equal(JSON.parse(result), str);
		}
	});

	it('keeps lone surrogates escaped as JSON.stringify does', () => {
		const str = 'ab\ud800cd\udc00ef\ud83d';
		assert.equal(stringifyLargeString(str, 3), JSON.stringify(str));
	});
});
