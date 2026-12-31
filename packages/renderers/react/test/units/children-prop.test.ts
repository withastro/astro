import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import renderer from '../../dist/server.js';
import rendererV17 from '../../dist/server-v17.js';

function Button({ children }: { children?: React.ReactNode }) {
	return React.createElement('button', null, children);
}

const markup = '<img src=x onerror=alert(1)>';
const escaped = '&lt;img src=x onerror=alert(1)&gt;';

for (const [name, render] of [
	[
		'server',
		(props: Record<string, any>, slots: Record<string, any> = {}, metadata: any = {}) =>
			renderer.renderToStaticMarkup.call(
				{ result: {}, options: {} } as any,
				Button,
				props,
				slots,
				metadata,
			),
	],
	[
		'server-v17',
		(props: Record<string, any>, slots: Record<string, any> = {}, metadata: any = {}) =>
			rendererV17.renderToStaticMarkup(Button, props, slots, metadata),
	],
] as const) {
	describe(`children prop (${name})`, () => {
		it('renders a string children prop as text', async () => {
			const { html } = await render({ children: markup });
			assert.equal(html.includes('<img'), false);
			assert.ok(html.includes(escaped), html);
		});

		it('renders a string children prop the same as the same text in the default slot', async () => {
			const metadata = { astroStaticSlot: true, hydrate: true };
			const fromProp = await render({ children: 'a & b' }, {}, metadata);
			const fromSlot = await render({}, { default: 'a &amp; b' }, metadata);
			assert.equal(fromProp.html, fromSlot.html);
		});

		it('renders the default slot as HTML', async () => {
			const { html } = await render({ children: 'ignored' }, { default: '<b>bold</b>' });
			assert.ok(html.includes('<b>bold</b>'), html);
			assert.equal(html.includes('ignored'), false);
		});
	});
}
