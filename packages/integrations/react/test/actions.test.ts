import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getActionState, withState } from '../src/actions.ts';

async function runWithState<T>(state: T): Promise<T | undefined> {
	const action = withState(async (formData: FormData) => {
		const request = new Request('https://example.com/', { method: 'POST', body: formData });
		return getActionState<T>({ request });
	});
	return action(state, new FormData());
}

describe('withState and getActionState', () => {
	/**
	 * @see https://github.com/withastro/astro/issues/18954
	 */
	it('returns undefined when the initial state is undefined', async () => {
		const result = await runWithState<undefined>(undefined);
		assert.equal(result, undefined);
	});

	it('round-trips a defined initial state', async () => {
		const result = await runWithState({ count: 1 });
		assert.deepEqual(result, { count: 1 });
	});

	it('round-trips a null initial state', async () => {
		const result = await runWithState(null);
		assert.equal(result, null);
	});
});
