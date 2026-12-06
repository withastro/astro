import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getActionState } from '../../dist/actions.js';

function formRequest(state: string) {
	return new Request('http://localhost/?_action=visit', {
		method: 'POST',
		body: new URLSearchParams({ _astroActionState: state }),
	});
}

describe('getActionState()', () => {
	it('returns undefined when the useActionState() initial state is undefined', async () => {
		const request = formRequest(String(JSON.stringify(undefined)));
		assert.equal(await getActionState({ request }), undefined);
	});

	it('parses JSON state', async () => {
		assert.deepEqual(await getActionState({ request: formRequest('{"data":1}') }), { data: 1 });
		assert.equal(await getActionState({ request: formRequest('null') }), null);
		assert.equal(await getActionState({ request: formRequest('"undefined"') }), 'undefined');
	});
});
