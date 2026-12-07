import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import React from 'react';
import { createServer, type ViteDevServer } from 'vite';

// `renderToString()` ignores `formState`, so with streaming disabled the action result must not
// reach the client either: `hydrateRoot()` given one expects markers the HTML does not have.
// See https://github.com/withastro/astro/issues/18975
describe('useActionState() with experimentalDisableStreaming', () => {
	let server: ViteDevServer;
	let renderer: any;

	before(async () => {
		server = await createServer({
			configFile: false,
			logLevel: 'silent',
			server: { middlewareMode: true },
		});
		({ default: renderer } = await server.ssrLoadModule(
			new URL('../src/server.ts', import.meta.url).pathname,
		));
	});

	after(async () => {
		await server.close();
	});

	// A stand-in for an Astro action passed through `withState()`: React reads `$$FORM_ACTION` for
	// the form's fields and `$$IS_SIGNATURE_EQUAL` to match it against `formState`.
	const like = Object.assign(async () => 'liked', {
		$$FORM_ACTION: () => ({ action: '/?_action=like', method: 'POST', data: new FormData() }),
		$$IS_SIGNATURE_EQUAL: (actionName: string) => actionName === 'like',
	});
	// React binds the current state to the action; a plain `bind()` would drop the properties above.
	Object.defineProperty(like, 'bind', { value: () => like });

	function Like() {
		const [state, formAction] = React.useActionState(like, 'initial');
		return React.createElement(
			'form',
			{ action: formAction },
			React.createElement('output', null, state),
		);
	}

	/** Renders the island for a GET, then for the POST of its form, and returns the second render. */
	async function renderAfterSubmit(options: Record<string, any>) {
		const page = { result: { request: new Request('http://localhost/') }, options };
		const { html } = await renderer.renderToStaticMarkup.call(page, Like, {}, {});
		const actionKey = /name="\$ACTION_KEY" value="([^"]+)"/.exec(html)?.[1];
		assert.ok(actionKey, html);

		const body = new FormData();
		body.set('$ACTION_KEY', actionKey);
		const request = new Request('http://localhost/?_action=like', { method: 'POST', body });
		const context = { result: { request, actionResult: 'liked' }, options };
		return renderer.renderToStaticMarkup.call(context, Like, {}, {});
	}

	it('renders the action result and passes it to the client when streaming', async () => {
		const { html, attrs } = await renderAfterSubmit({});
		assert.ok(html.includes('<output>liked</output>'), html);
		assert.ok(html.includes('<!--F!-->'), html);
		assert.equal(attrs['data-action-result'], '"liked"');
	});

	it('does not pass the action result to the client when streaming is disabled', async () => {
		const { html, attrs } = await renderAfterSubmit({ experimentalDisableStreaming: true });
		// `renderToString()` keeps the initial state and writes no `<!--F!-->`/`<!--F-->` marker.
		assert.ok(html.includes('<output>initial</output>'), html);
		assert.ok(!html.includes('<!--F'), html);
		assert.equal(attrs['data-action-result'], undefined);
		assert.equal(attrs['data-action-key'], undefined);
		assert.equal(attrs['data-action-name'], undefined);
	});
});
