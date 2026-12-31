import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import convert from '../dist/vnode-children.js';

let getChildren: (childString: string, experimentalReactChildren: boolean) => any;

// Strips keys and undefined props, which differ between the server and client converters
// without affecting hydration.
function normalize(node: any): any {
	if (Array.isArray(node)) return node.map(normalize);
	if (typeof node !== 'object' || node === null) return node;
	const props: Record<string, any> = {};
	for (const [name, value] of Object.entries<any>(node.props)) {
		if (value !== undefined) props[name] = name === 'children' ? normalize(value) : value;
	}
	return { type: node.type, props };
}

describe('experimental react children on the client', () => {
	before(async () => {
		const { document, Node } = parseHTML('<html><body></body></html>');
		Object.assign(globalThis, { document, Node });
		({ getChildren } = await import('../dist/client.js'));
	});

	it('keeps top-level text', () => {
		const children = getChildren('Hello <b>world</b>', true);
		assert.equal(children[0], 'Hello ');
		assert.equal(children[1].type, 'b');
	});

	// Hydration fails with React error #418 when these trees differ.
	// See: https://github.com/withastro/astro/issues/18792
	for (const html of [
		'Hello <b>world</b>',
		'<strong>a</strong> <em>b</em>',
		'<p><strong>Hello</strong> <em>world</em></p>',
		'\n\t<p>a</p>\n\t<p>b</p>\n',
		'<span class="title" id="main">Hi <img src="x"></span>',
	]) {
		it(`builds the same children as the server for ${JSON.stringify(html)}`, () => {
			assert.deepEqual(normalize(getChildren(html, true)), normalize(convert(html)));
		});
	}
});
