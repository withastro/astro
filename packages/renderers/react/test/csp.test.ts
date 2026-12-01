import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import React from 'react';
import { createServer, type ViteDevServer } from 'vite';

function sha256(text: string) {
	return 'sha256-' + createHash('sha256').update(text).digest('base64');
}

function createResult(shouldInjectCspMetaTags: boolean) {
	return {
		shouldInjectCspMetaTags,
		cspAlgorithm: 'SHA-256',
		_metadata: { extraScriptHashes: [] as string[] },
	};
}

// React 19 writes an inline form replay script after forms with a function `action`.
// See https://github.com/withastro/astro/issues/18905
describe('security.csp', () => {
	let server: ViteDevServer;
	let renderer: any;

	before(async () => {
		server = await createServer({
			configFile: false,
			server: { middlewareMode: true },
			plugins: [
				{
					name: 'react-renderer-options',
					resolveId(id) {
						if (id === 'astro:react:opts') return '\0react-options';
					},
					load(id) {
						if (id === '\0react-options') return 'export default {}';
					},
				},
			],
		});
		({ default: renderer } = await server.ssrLoadModule(
			new URL('../src/server.ts', import.meta.url).pathname,
		));
	});

	after(async () => {
		await server.close();
	});

	const FormWithAction = () =>
		React.createElement(
			'form',
			{ action: async () => {} },
			React.createElement('button', null, 'Send'),
		);

	it('adds the hash of the React form replay script', async () => {
		const result = createResult(true);
		const { html } = await renderer.renderToStaticMarkup.call({ result }, FormWithAction, {}, {});
		const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
		assert.ok(script?.includes('addEventListener("submit"'), html);
		assert.deepEqual(result._metadata.extraScriptHashes, [sha256(script!)]);
	});

	it('does not add hashes for inline scripts authored by the component', async () => {
		const result = createResult(true);
		const Component = () =>
			React.createElement('script', { dangerouslySetInnerHTML: { __html: 'console.log(1)' } });
		await renderer.renderToStaticMarkup.call({ result }, Component, {}, {});
		assert.deepEqual(result._metadata.extraScriptHashes, []);
	});

	it('does not add hashes when CSP is disabled', async () => {
		const result = createResult(false);
		await renderer.renderToStaticMarkup.call({ result }, FormWithAction, {}, {});
		assert.deepEqual(result._metadata.extraScriptHashes, []);
	});
});
