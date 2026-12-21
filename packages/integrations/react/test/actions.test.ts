import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getActionState, withState } from '../src/actions.ts';

function formRequest(body: FormData | URLSearchParams) {
	return new Request('https://example.com/', { method: 'POST', body });
}

async function runWithState<T>(state: T): Promise<T | undefined> {
	const action = withState(async (formData: FormData) =>
		getActionState<T>({ request: formRequest(formData) }),
	);
	return action(state, new FormData());
}

/**
 * @see https://github.com/withastro/astro/issues/18954
 */
describe('withState and getActionState', () => {
	it('returns undefined when the initial state is undefined', async () => {
		const result = await runWithState<undefined>(undefined);
		assert.equal(result, undefined);
	});

	for (const state of [{ count: 1 }, null, '', 0, false]) {
		it(`round-trips ${JSON.stringify(state)}`, async () => {
			assert.deepEqual(await runWithState(state), state);
		});
	}

	it('stores an undefined initial state for progressive enhancement', async () => {
		const action = Object.assign(async (_formData: FormData) => undefined, {
			$$FORM_ACTION: () => ({ name: 'visit', data: new FormData() }),
		});
		const bound = withState(action).bind(null, undefined) as unknown as {
			$$FORM_ACTION: () => { data: FormData };
		};
		const data = bound.$$FORM_ACTION().data;
		const body = new URLSearchParams([...data].map(([key, value]) => [key, String(value)]));

		assert.equal(body.get('_astroActionState'), '');
		assert.equal(await getActionState({ request: formRequest(body) }), undefined);
	});

	it('throws when the state field is missing', async () => {
		await assert.rejects(getActionState({ request: formRequest(new FormData()) }), {
			message: '`getActionState()` could not find a state object.',
		});
	});
});
