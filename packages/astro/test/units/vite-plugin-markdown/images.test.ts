import assert from 'node:assert/strict';
import { it } from 'node:test';
import { getMarkdownCodeForImages } from '../../../dist/vite-plugin-markdown/images.js';

it('rejects queries on local Markdown image imports', () => {
	const local = [{ raw: './cover.png?preview=small.png', safeName: 'cover' }];
	assert.throws(() => getMarkdownCodeForImages(local, [], ''), /Invalid local image path/);
});

it('keeps remote image queries out of local imports', () => {
	const local = [{ raw: './cover.png', safeName: 'cover' }];
	const code = getMarkdownCodeForImages(local, ['https://example.com/cover.png?v=1'], '');
	assert.match(code, /import Astro__cover from "\.\/cover\.png"/);
	assert.doesNotMatch(code, /import .* from "https:/);
});
