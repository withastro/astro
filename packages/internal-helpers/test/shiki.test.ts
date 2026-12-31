import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createShikiHighlighter } from '../dist/shiki.js';

describe('createShikiHighlighter', () => {
	it('does not mutate the provided langAlias object', async () => {
		const langAlias = {};
		const highlighter = await createShikiHighlighter({ langAlias });

		// Highlight a JavaScript code block, which causes Shiki to register
		// built-in aliases (js, cjs, mjs) for the "javascript" grammar.
		await highlighter.codeToHtml('const x = 1;', 'javascript', {});

		assert.deepStrictEqual(
			langAlias,
			{},
			'langAlias should not be mutated by Shiki language loading',
		);
	});

	describe('attributes', () => {
		const value = 'a.js</noscript></iframe><script>bad()</script>';
		const escaped = 'a.js&lt;/noscript>&lt;/iframe>&lt;script>bad()&lt;/script>';

		it('escapes < in attribute values of the root element', async () => {
			const highlighter = await createShikiHighlighter();
			const html = await highlighter.codeToHtml('a < b', 'js', {
				attributes: { title: value, class: value, 'data-empty': '' },
			});

			assert.ok(!html.includes('<script>'), html);
			assert.ok(html.startsWith('<pre '), html);
			assert.ok(html.includes(`title="${escaped}"`), html);
			assert.ok(html.includes(`class="astro-code github-dark ${escaped}"`), html);
			assert.ok(html.includes('data-empty=""'), html);
			// Code content keeps its own escaping.
			assert.ok(html.includes('&#x3C;'), html);
		});

		it('escapes < in attribute values of inline code', async () => {
			const highlighter = await createShikiHighlighter();
			const html = await highlighter.codeToHtml('a < b', 'js', {
				inline: true,
				attributes: { title: value },
			});

			assert.ok(!html.includes('<script>'), html);
			assert.ok(html.startsWith('<code '), html);
			assert.ok(html.includes(`title="${escaped}"`), html);
		});

		it('leaves attribute values without < unchanged', async () => {
			const highlighter = await createShikiHighlighter();
			const html = await highlighter.codeToHtml('x', 'js', {
				attributes: { title: 'a > b & "c"' },
			});

			assert.ok(html.includes('title="a > b &#x26; &#x22;c&#x22;"'), html);
		});
	});
});
