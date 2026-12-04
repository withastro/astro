import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import convert from '../dist/vnode-children.js';

describe('experimental react children', () => {
	it('has undefined as children for direct children', () => {
		const [imgVNode] = convert('<img src="abc"></img>');
		assert.deepEqual(imgVNode.props.children, undefined);
	});

	it('has undefined as children for nested children', () => {
		const [divVNode] = convert('<div><img src="xyz"></img></div>');
		const [imgVNode] = divVNode.props.children;
		assert.deepEqual(imgVNode.props.children, undefined);
	});

	it('maps class attribute to className', () => {
		const [spanVNode] = convert('<span class="title">Hello</span>');
		assert.equal(spanVNode.props.className, 'title');
		assert.equal(spanVNode.props.class, undefined);
	});

	it('generates unique keys for children', () => {
		const children = convert('<span class="first">A</span><span class="second">B</span>');
		assert.equal(children.length, 2);
		assert.ok(children[0].key, 'First child should have a key');
		assert.ok(children[1].key, 'Second child should have a key');
		assert.notEqual(children[0].key, children[1].key, 'Children should have unique keys');
	});

	it('preserves other attributes alongside className', () => {
		const [spanVNode] = convert('<span class="title" id="main" data-test="value">Hello</span>');
		assert.equal(spanVNode.props.className, 'title');
		assert.equal(spanVNode.props.id, 'main');
		assert.equal(spanVNode.props['data-test'], 'value');
	});

	it('decodes character references in text and attribute values', () => {
		const [pVNode] = convert(
			'<p title="Tom &amp; Jerry&#39;s">Don&#39;t panic &amp; carry&nbsp;on &copy;</p>',
		);
		assert.equal(pVNode.props.title, "Tom & Jerry's");
		assert.deepEqual(pVNode.props.children, ["Don't panic & carry\u00a0on ©"]);
	});

	it('keeps text inside script and style elements as written', () => {
		const [scriptVNode, styleVNode] = convert(
			'<script>a = "&amp;";</script><STYLE>a::after { content: "&amp;"; }</STYLE>',
		);
		assert.deepEqual(scriptVNode.props.children, ['a = "&amp;";']);
		assert.deepEqual(styleVNode.props.children, ['a::after { content: "&amp;"; }']);
	});
});

describe('experimental react children whitespace', () => {
	it('keeps whitespace text inside elements', () => {
		const [pVNode] = convert('<p><strong>Hello</strong> <em>world</em></p>');
		assert.equal(pVNode.props.children[1], ' ');
		const [preVNode] = convert('<pre><b>Hello</b>\n<b>world</b></pre>');
		assert.equal(preVNode.props.children[1], '\n');
	});

	it('keeps top-level text and spaces between top-level elements', () => {
		const [text, bVNode] = convert('Hello <b>world</b>');
		assert.equal(text, 'Hello ');
		assert.equal(bVNode.type, 'b');
		assert.equal(convert('<b>a</b> <i>b</i>')[1], ' ');
	});

	it('drops whitespace with a line break between top-level elements', () => {
		const children = convert('\n\t<p>a</p>\n\t<p>b</p>\n');
		assert.deepEqual(
			children.map((c: any) => c.type),
			['p', 'p'],
		);
	});

	// See: https://github.com/withastro/astro/issues/18934
	it('keeps a no-break space with a line break between top-level elements', () => {
		assert.equal(convert('<b>A</b>&nbsp;\n<i>B</i>')[1], '\u00A0\n');
		assert.equal(convert('&nbsp;\n<b>A</b>')[0], '\u00A0\n');
	});

	it('drops an encoded line break between top-level elements', () => {
		const children = convert('<b>A</b>&#10;<i>B</i>');
		assert.deepEqual(
			children.map((c: any) => c.type),
			['b', 'i'],
		);
	});

	it('trims only HTML whitespace from the children', () => {
		assert.equal(convert('\u00A0\n<b>A</b>')[0], '\u00A0\n');
		assert.equal(convert('<b>A</b>\u00A0\n')[1], '\u00A0');
		assert.equal(convert('&emsp;<b>A</b>')[0], '\u2003');
		assert.equal(convert('&#32;<b>A</b>')[0].type, 'b');
	});

	it('drops the line break right after a pre start tag', () => {
		const [preVNode] = convert('<pre>\nA</pre>');
		assert.deepEqual(preVNode.props.children, ['A']);
		const [preVNode2] = convert('<pre>\n\n<b>A</b></pre>');
		assert.equal(preVNode2.props.children[0], '\n');
	});
});
