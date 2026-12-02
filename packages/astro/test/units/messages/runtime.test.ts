import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatErrorMessage } from '../../../dist/core/messages/runtime.js';

// a four frame chain plus the astro internals at the bottom, like the repro in the issue
const stack = [
	'Error: boom',
	'    at fourth (/app/chunks/index.mjs:55:8)',
	'    at third (/app/chunks/index.mjs:52:9)',
	'    at second (/app/chunks/index.mjs:49:9)',
	'    at first (/app/chunks/index.mjs:46:9)',
	'    at /app/chunks/index.mjs:64:2',
	'    at index (/app/chunks/index.mjs:26:10)',
	'    at callComponentAsTemplateResultOrResponse (/app/node_modules/astro/dist/runtime/server/index.js:10:1)',
	'    at renderToString (/app/node_modules/astro/dist/runtime/server/index.js:20:1)',
].join('\n');

function makeError() {
	const err = new Error('boom');
	err.stack = stack;
	return err;
}

describe('formatErrorMessage', () => {
	it('keeps every frame of the user stack trace', () => {
		const output = formatErrorMessage(makeError(), false);

		for (const frame of ['at fourth', 'at third', 'at second', 'at first', 'at index']) {
			assert.ok(output.includes(frame), `expected "${frame}" in:\n${output}`);
		}
	});

	it('still cuts the astro internals off the end', () => {
		const output = formatErrorMessage(makeError(), false);

		assert.ok(!output.includes('renderToString'), `unexpected internal frame in:\n${output}`);
		assert.ok(output.includes('See full stack trace in the browser'), output);
	});
});
