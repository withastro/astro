import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import renderer from '../../dist/server.js';

function Hidden({ show }: { show: boolean }) {
	return show ? React.createElement('p', null, 'Hidden') : null;
}

// A Preact vnode, as returned by a hookless Preact component.
function PreactLike() {
	return { type: 'p', props: {}, key: null, constructor: undefined };
}

function ReactArray() {
	return [React.createElement('p', { key: 'a' }, 'Hidden'), null];
}

function PreactArray() {
	return [PreactLike()];
}

function Throws(): null {
	throw new Error('boom');
}

function check(Component: any, options: Record<string, unknown>, props: Record<string, unknown>) {
	return renderer.check.call({ result: {}, options } as any, Component, props, {}, {
		componentUrl: '/src/react/Component.tsx',
	} as any);
}

describe('check', () => {
	it('claims a null render when the include filter matches the component', async () => {
		assert.equal(await check(Hidden, { include: /\/src\/react\// }, { show: false }), true);
	});

	it('rejects a null render without an include/exclude filter', async () => {
		assert.equal(await check(Hidden, {}, { show: false }), false);
	});

	it('rejects a component that the include filter does not match', async () => {
		assert.equal(await check(Hidden, { include: /\/src\/preact\// }, { show: true }), false);
	});

	it('claims an array of React elements when the filter matches', async () => {
		assert.equal(await check(ReactArray, { include: /\/src\/react\// }, {}), true);
	});

	it('rejects an array of React elements without a filter', async () => {
		assert.equal(await check(ReactArray, {}, {}), false);
	});

	it('rejects an array of Preact vnodes even when the filter matches', async () => {
		assert.equal(await check(PreactArray, { include: /\.tsx$/ }, {}), false);
	});

	it('rejects a Preact vnode even when the filter matches', async () => {
		assert.equal(await check(PreactLike, { include: /\.tsx$/ }, {}), false);
	});

	it('rethrows render errors when the filter matches', async () => {
		await assert.rejects(check(Throws, { include: /\/src\/react\// }, {}), /boom/);
	});

	it('swallows render errors without a filter', async () => {
		assert.equal(await check(Throws, {}, {}), false);
	});
});
