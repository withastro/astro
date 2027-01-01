import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createKey } from '@astrojs/runtime/_internal/core/encryption.js';
import {
	ServerIslandComponent,
	containsServerDirective,
	renderServerIslandRuntime,
} from '@astrojs/runtime/_internal/server/render/server-islands.js';
import { SERVER_ISLAND_START } from '@astrojs/runtime/_internal/server/render/server-islands-shared.js';
import type { SSRResult } from '../../../dist/types/public/internal.js';
import type {
	RenderDestination,
	RenderDestinationChunk,
} from '@astrojs/runtime/_internal/server/render/common.js';
import type { ComponentSlotValue } from '@astrojs/runtime/_internal/server/render/slot.js';
import {
	createComponent,
	createHeadAndContent,
	renderComponent,
	renderTemplate,
} from '../../../dist/runtime/server/index.js';
import { renderComponentToString } from '@astrojs/runtime/_internal/server/render/component.js';
import { createMockResult } from '../mocks.ts';

// #region Helpers

function createStubResult(overrides: Partial<SSRResult> = {}) {
	return createMockResult({
		getServerIslandNameMap: async () =>
			new Map([
				['src/components/Island.astro', 'Island'],
				['src/components/BigIsland.astro', 'BigIsland'],
			]),
		...overrides,
	});
}

/** Collect all chunks written to a destination into a single string. */
function createDestination() {
	const chunks: RenderDestinationChunk[] = [];
	const destination: RenderDestination = {
		write(chunk: RenderDestinationChunk) {
			chunks.push(chunk);
		},
	};
	return {
		destination,
		/** Returns all written chunks concatenated as a string. Call after render() completes. */
		output() {
			return chunks.map((c) => String(c)).join('');
		},
	};
}

/** Minimal props for a server island pointing at Island.astro. */
function islandProps(extra = {}) {
	return {
		'server:component-path': 'src/components/Island.astro',
		'server:component-export': 'default',
		'server:component-directive': 'server',
		'server:defer': true,
		...extra,
	};
}

// #endregion

// #region containsServerDirective

describe('containsServerDirective', () => {
	it('returns true when server:component-directive is present', () => {
		assert.equal(containsServerDirective({ 'server:component-directive': 'server' }), true);
	});

	it('returns false when server:component-directive is absent', () => {
		assert.equal(containsServerDirective({ foo: 'bar' }), false);
	});

	it('returns false for an empty props object', () => {
		assert.equal(containsServerDirective({}), false);
	});
});

/**
 * Evaluates the server island runtime followed by `islandContent` (the body of
 * the island's module script) with stubbed `fetch` and `document` globals.
 * Resolves or rejects like the browser's module evaluation would.
 */
function runIslandScript(islandContent: string, fetch: () => Promise<Response>) {
	const runtime = renderServerIslandRuntime()
		.replace(/^<script>/, '')
		.replace(/<\/script>$/, '');
	const hostScript = { previousSibling: null, before() {}, remove() {} };
	const document = { querySelector: () => hostScript };
	const AsyncFunction = (async () => {}).constructor as FunctionConstructor;
	return new AsyncFunction('fetch', 'document', `${runtime}\n${islandContent}`)(fetch, document);
}

/**
 * Run `replaceServerIsland` against a minimal fake DOM: a flat list of sibling nodes that ends with
 * the island script. Returns the sibling list after the replacement as readable labels.
 */
async function runIslandScriptOnSiblings(
	siblings: Array<{ type: 'comment' | 'text' | 'element' | 'island-script'; data: string }>,
	html = '<p>island</p>',
) {
	const nodes: any[] = [];
	const makeNode = (nodeType: number, data: string | undefined, label: string) => {
		const node: any = {
			nodeType,
			data,
			label,
			get previousSibling() {
				const index = nodes.indexOf(node);
				return index > 0 ? nodes[index - 1] : null;
			},
			remove() {
				nodes.splice(nodes.indexOf(node), 1);
			},
			hasAttribute(name: string) {
				return name === 'data-island-id' && label.startsWith('island-script');
			},
			before(other: any) {
				nodes.splice(nodes.indexOf(node), 0, other);
			},
		};
		return node;
	};
	for (const { type, data } of siblings) {
		const nodeType = type === 'comment' ? 8 : type === 'text' ? 3 : 1;
		nodes.push(makeNode(nodeType, nodeType === 1 ? undefined : data, `${type}:${data}`));
	}
	const hostScript = makeNode(1, undefined, 'island-script:self');
	nodes.push(hostScript);

	const runtime = renderServerIslandRuntime()
		.replace(/^<script>/, '')
		.replace(/<\/script>$/, '');
	const document = {
		querySelector: () => hostScript,
		createRange: () => ({
			createContextualFragment: (content: string) => makeNode(11, undefined, `island:${content}`),
		}),
	};
	const response = new Response(html, { headers: { 'content-type': 'text/html' } });
	const AsyncFunction = (async () => {}).constructor as FunctionConstructor;
	await new AsyncFunction(
		'document',
		'response',
		`${runtime}\nawait replaceServerIsland('id', response);`,
	)(document, response);
	return nodes.map((node) => node.label);
}

// #endregion

// #region renderServerIslandRuntime

describe('renderServerIslandRuntime', () => {
	it('returns a <script> tag containing the replaceServerIsland function', () => {
		const output = renderServerIslandRuntime();
		assert.ok(output.includes('<script>'), 'should include opening <script> tag');
		assert.ok(output.includes('</script>'), 'should include closing </script> tag');
		assert.ok(
			output.includes('replaceServerIsland'),
			'should include the replaceServerIsland function',
		);
	});

	it('escapes </script> sequences inside the runtime script', () => {
		const output = renderServerIslandRuntime();
		// The content between the script tags must not contain an unescaped </script
		// (only the closing tag at the very end is allowed)
		const inner = output.replace(/^<script>/, '').replace(/<\/script>$/, '');
		assert.ok(
			!inner.includes('</script'),
			'inner script content should not contain unescaped </script',
		);
	});

	it('keeps the fallback when reading the island response body fails', async () => {
		const response = new Response('<p>island</p>', { headers: { 'content-type': 'text/html' } });
		response.text = () => Promise.reject(new TypeError('network error'));
		await runIslandScript(`await replaceServerIsland('id', await fetch());`, async () => response);
	});

	it('removes the whole fallback, including comments inside it', async () => {
		const result = await runIslandScriptOnSiblings([
			{ type: 'element', data: 'before' },
			{ type: 'comment', data: SERVER_ISLAND_START },
			{ type: 'comment', data: '[' },
			{ type: 'element', data: 'fallback-a' },
			{ type: 'comment', data: ' loading ' },
			{ type: 'element', data: 'fallback-b' },
			{ type: 'comment', data: ']' },
		]);
		assert.deepEqual(result, ['element:before', 'island:<p>island</p>']);
	});

	it('removes a fallback without comments up to the start marker only', async () => {
		const result = await runIslandScriptOnSiblings([
			{ type: 'comment', data: 'unrelated' },
			{ type: 'element', data: 'before' },
			{ type: 'comment', data: SERVER_ISLAND_START },
			{ type: 'text', data: 'Loading...' },
		]);
		assert.deepEqual(result, ['comment:unrelated', 'element:before', 'island:<p>island</p>']);
	});

	it('keeps the previous behavior when the start marker is not a sibling', async () => {
		const result = await runIslandScriptOnSiblings([
			{ type: 'element', data: 'before' },
			{ type: 'comment', data: 'unrelated' },
			{ type: 'text', data: 'Loading...' },
		]);
		assert.deepEqual(result, ['element:before', 'island:<p>island</p>']);
	});

	it('does not remove content of an earlier island when its own marker is missing', async () => {
		const result = await runIslandScriptOnSiblings([
			{ type: 'comment', data: SERVER_ISLAND_START },
			{ type: 'element', data: 'other-fallback' },
			{ type: 'island-script', data: 'other' },
			{ type: 'comment', data: ' note ' },
			{ type: 'text', data: 'Loading...' },
		]);
		assert.deepEqual(result, [
			`comment:${SERVER_ISLAND_START}`,
			'element:other-fallback',
			'island-script:other',
			'island:<p>island</p>',
		]);
	});
});

// #endregion

// #region ServerIslandComponent

describe('ServerIslandComponent', () => {
	// #region getIslandContent()
	describe('getIslandContent()', () => {
		it('omits props from the URL when no user props are provided', async () => {
			const result = createStubResult();
			const component = new ServerIslandComponent(result, islandProps(), {}, 'Island');
			const content = await component.getIslandContent();
			// Matches `p=` with nothing after it before the next param or quote,
			// e.g. `?e=...&p=&s=` (GET) or `encryptedProps: ''` (POST).
			// This confirms the encrypted props value is empty when no user props are passed.
			const emptyPropsPattern = /[?&]p=(?:&|')/;
			assert.ok(emptyPropsPattern.test(content), `expected empty p= in URL, got: ${content}`);
		});

		it('includes encrypted props in the URL when user props are provided', async () => {
			const result = createStubResult();
			const props = islandProps({ message: 'hello' });
			const component = new ServerIslandComponent(result, props, {}, 'Island');
			const content = await component.getIslandContent();
			// p= should be non-empty when props are present
			assert.ok(!content.includes("'p', ''"), 'p= should not be empty when props are present');
		});

		it('produces different ciphertexts on each call (IV randomness)', async () => {
			const result = createStubResult();
			const propsA = islandProps({ value: 'test' });
			const propsB = islandProps({ value: 'test' });
			const compA = new ServerIslandComponent(result, propsA, {}, 'Island');
			const compB = new ServerIslandComponent(result, propsB, {}, 'Island');
			const [contentA, contentB] = await Promise.all([
				compA.getIslandContent(),
				compB.getIslandContent(),
			]);
			// Two separate instances with identical props should produce different encrypted values
			assert.notEqual(contentA, contentB, 'encrypted values should differ due to unique IVs');
		});

		it('uses a GET request for small payloads (under 2048 chars)', async () => {
			const result = createStubResult();
			const component = new ServerIslandComponent(result, islandProps(), {}, 'Island');
			const content = await component.getIslandContent();
			// A small payload should use a plain fetch() GET call (no method: 'POST')
			assert.ok(!content.includes("method: 'POST'"), 'small payloads should use GET, not POST');
			assert.ok(content.includes('fetch("'), 'should use fetch()');
		});

		it('uses a POST request for large payloads (over 2048 chars)', async () => {
			const result = createStubResult();
			// Create a large prop value to push past the 2048 character URL limit
			const largeValue = 'x'.repeat(2048);
			const props = islandProps({ data: largeValue });
			const component = new ServerIslandComponent(result, props, {}, 'Island');
			const content = await component.getIslandContent();
			assert.ok(content.includes("method: 'POST'"), 'large payloads should fall back to POST');
		});

		for (const [label, props] of [
			['GET', islandProps()],
			['POST', islandProps({ data: 'x'.repeat(2048) })],
		] as const) {
			it(`does not throw when the ${label} island fetch rejects`, async () => {
				const result = createStubResult();
				const component = new ServerIslandComponent(result, props, {}, 'Island');
				const content = await component.getIslandContent();
				let fetchCalls = 0;
				await runIslandScript(content, () => {
					fetchCalls++;
					return Promise.reject(new TypeError('Failed to fetch'));
				});
				assert.equal(fetchCalls, 1);
			});
		}

		it('builds the island URL from base + componentId', async () => {
			const result = createStubResult({ base: '/app' });
			const component = new ServerIslandComponent(result, islandProps(), {}, 'Island');
			const content = await component.getIslandContent();
			assert.ok(
				content.includes('/app/_server-islands/Island'),
				`island URL should include base + componentId, got: ${content}`,
			);
		});

		it('escapes the island URL for script and attribute contexts', async () => {
			const result = createStubResult({ base: '/"</script><script>test</script>' });
			const component = new ServerIslandComponent(result, islandProps(), {}, 'Island');
			const content = await component.getIslandContent();
			const preload = String(result._metadata.extraHead[0]);

			assert.ok(!content.includes('</script>'));
			assert.ok(content.includes('\\u003c/script>'));
			assert.ok(preload.includes('&quot;'));
			assert.ok(!preload.includes('href="/"'));
		});

		it('appends a trailing slash when trailingSlash is "always"', async () => {
			const result = createStubResult({ trailingSlash: 'always' });
			const component = new ServerIslandComponent(result, islandProps(), {}, 'Island');
			const content = await component.getIslandContent();
			assert.ok(
				content.includes('/_server-islands/Island/'),
				`should append trailing slash, got: ${content}`,
			);
		});

		it('does not append a trailing slash when trailingSlash is "never"', async () => {
			const result = createStubResult({ trailingSlash: 'never' });
			const component = new ServerIslandComponent(result, islandProps(), {}, 'Island');
			const content = await component.getIslandContent();
			assert.ok(
				!content.includes('/_server-islands/Island/'),
				`should NOT append trailing slash, got: ${content}`,
			);
		});

		it('the encrypted componentExport round-trips correctly', async () => {
			const key = await createKey();
			const result = createStubResult({ key: Promise.resolve(key) });
			const component = new ServerIslandComponent(result, islandProps(), {}, 'Island');
			await component.getIslandContent();
			// Extract the encrypted export value embedded in the generated script
			// The GET path embeds it in the URL; POST path embeds it in the data object.
			// We verify the field is encrypted (not plaintext "default") in both cases.
			const content = await component.getIslandContent();
			assert.ok(
				!content.includes('"default"') && !content.includes("'default'"),
				'componentExport should be encrypted, not plaintext "default"',
			);
		});

		it('removes internal server: props before encrypting user props', async () => {
			const key = await createKey();
			const result = createStubResult({ key: Promise.resolve(key) });
			const props = islandProps({ userProp: 'visible' });
			const component = new ServerIslandComponent(result, props, {}, 'Island');
			await component.getIslandContent();
			// After getIslandContent(), the internal props should have been removed from this.props
			for (const internalKey of [
				'server:component-path',
				'server:component-export',
				'server:component-directive',
				'server:defer',
			]) {
				assert.ok(
					!(internalKey in component.props),
					`internal prop ${internalKey} should be removed`,
				);
			}
			// The user prop should remain
			assert.ok('userProp' in component.props, 'user prop should still be present');
		});

		it('resolves the island name from a root-relative key for an absolute path', async () => {
			const result = await createStubResult({
				getServerIslandNameMap: async () => new Map([['/src/components/Island.astro', 'Island']]),
			});
			const props = islandProps({
				'server:component-path': '/build/project/src/components/Island.astro',
			});
			const component = new ServerIslandComponent(result, props, {}, 'Island');
			const content = await component.getIslandContent();
			assert.ok(
				content.includes('/_server-islands/Island'),
				`island URL should use the resolved name, got: ${content}`,
			);
		});

		it('throws when the component path is not in serverIslandNameMap', async () => {
			const result = createStubResult();
			const props = islandProps({ 'server:component-path': 'src/components/Unknown.astro' });
			const component = new ServerIslandComponent(result, props, {}, 'Unknown');
			await assert.rejects(
				() => component.getIslandContent(),
				/Could not find server component name/,
			);
		});
	});
	// #endregion

	// #region init()
	describe('init()', () => {
		it('records CSP script hashes once when called repeatedly', async () => {
			const result = createStubResult();
			const component = new ServerIslandComponent(result, islandProps(), {}, 'Island');
			await component.init();
			await component.init();
			assert.equal(result._metadata.extraScriptHashes.length, 2);
		});
	});
	// #endregion

	// #region render()
	describe('render()', () => {
		it('emits the server-island-start HTML comment marker', async () => {
			const result = createStubResult();
			const component = new ServerIslandComponent(result, islandProps(), {}, 'Island');
			const dest = createDestination();
			await component.render(dest.destination);
			const out = dest.output();
			assert.ok(
				out.includes('server-island-start'),
				`should emit server-island-start marker, got: ${out}`,
			);
		});

		it('emits a <script data-island-id> tag', async () => {
			const result = createStubResult();
			const component = new ServerIslandComponent(result, islandProps(), {}, 'Island');
			const dest = createDestination();
			await component.render(dest.destination);
			const out = dest.output();
			assert.ok(
				out.includes('data-island-id'),
				`should emit data-island-id script tag, got: ${out}`,
			);
		});

		it('renders fallback slot content inline', async () => {
			const result = createStubResult();
			// The fallback slot is a function that returns a renderable value
			const fallbackSlot: ComponentSlotValue = () => renderTemplate`Loading...`;
			const component = new ServerIslandComponent(
				result,
				islandProps(),
				{ fallback: fallbackSlot },
				'Island',
			);
			const dest = createDestination();
			await component.render(dest.destination);
			const out = dest.output();
			assert.ok(
				out.includes('Loading...'),
				`fallback content should appear in rendered output, got: ${out}`,
			);
		});

		it('does not render non-fallback slot content inline', async () => {
			const result = createStubResult();
			// A non-fallback slot called "content" — its HTML should NOT appear directly in render()
			// output; instead it is encrypted and sent to the island endpoint.
			const contentSlot: ComponentSlotValue = () =>
				renderTemplate`Slot content that should be encrypted`;
			const component = new ServerIslandComponent(
				result,
				islandProps(),
				{ content: contentSlot },
				'Island',
			);
			const dest = createDestination();
			await component.render(dest.destination);
			const out = dest.output();
			assert.ok(
				!out.includes('Slot content that should be encrypted'),
				`non-fallback slot content should NOT appear inline in render output, got: ${out}`,
			);
		});

		it('places the server-island-start marker before the island script tag', async () => {
			const result = createStubResult();
			const component = new ServerIslandComponent(result, islandProps(), {}, 'Island');
			const dest = createDestination();
			await component.render(dest.destination);
			const out = dest.output();

			const markerIndex = out.indexOf('server-island-start');
			const scriptIndex = out.indexOf('data-island-id');
			assert.ok(markerIndex > -1, 'server-island-start marker should be present');
			assert.ok(scriptIndex > -1, 'data-island-id script should be present');
			assert.ok(markerIndex < scriptIndex, 'marker should appear before the island script');
		});
	});
	// #endregion
});

// #endregion

// #region renderComponentToString

describe('renderComponentToString() with a server island', () => {
	// The factory body is never invoked: server islands short-circuit to a
	// `ServerIslandComponent` before the component itself is rendered.
	const Island = createComponent(() => renderTemplate`<p>island</p>`);

	/** A propagating component whose head content must reach `extraHead`. */
	const StyledContent = createComponent({
		factory: () =>
			createHeadAndContent(
				'<style>.nested-content{}</style>' as any,
				renderTemplate`<p>styled content</p>`,
			),
		propagation: 'self',
	});

	function withTimeout<T>(promise: Promise<T>, ms = 2000): Promise<T> {
		return Promise.race([
			promise,
			new Promise<never>((_, reject) =>
				setTimeout(() => reject(new Error(`timed out after ${ms}ms (deadlock)`)), ms),
			),
		]);
	}

	it('does not deadlock when rendered inside a pending slot evaluation', async () => {
		// Models an MDX island inside an Astro component slot on a propagation
		// route (#18156): the enclosing slot pre-render is queued in
		// `pendingSlotEvaluations` and is itself awaiting the island render.
		const result = createStubResult();
		result._metadata.routeHasPropagation = true;
		const enclosingSlot = Promise.resolve().then(() =>
			renderComponentToString(result, 'Island', Island, islandProps()),
		);
		result._metadata.pendingSlotEvaluations.push(enclosingSlot);

		const html = await withTimeout(enclosingSlot);
		assert.ok(html.includes('data-island-id'), `expected island script, got: ${html}`);
	});

	it('collects head content from propagating components inside the island slots', async () => {
		const result = createStubResult();
		result._metadata.routeHasPropagation = true;
		const slots = {
			default: () => renderTemplate`${renderComponent(result, 'StyledContent', StyledContent, {})}`,
		};
		const enclosingSlot = Promise.resolve().then(() =>
			renderComponentToString(result, 'Island', Island, islandProps(), slots),
		);
		result._metadata.pendingSlotEvaluations.push(enclosingSlot);

		await withTimeout(enclosingSlot);
		assert.ok(
			result._metadata.extraHead.includes('<style>.nested-content{}</style>'),
			`expected nested head content in extraHead, got: ${JSON.stringify(result._metadata.extraHead)}`,
		);
	});

	it('initializes each island once, producing one set of CSP script hashes per island', async () => {
		const result = createStubResult();
		await renderComponentToString(result, 'Island', Island, islandProps());
		assert.equal(result._metadata.extraScriptHashes.length, 2);

		// A later island render re-runs head collection over every registered
		// propagator, including the first island.
		await renderComponentToString(result, 'Island', Island, islandProps());
		assert.equal(result._metadata.extraScriptHashes.length, 4);
	});
});

// #endregion
