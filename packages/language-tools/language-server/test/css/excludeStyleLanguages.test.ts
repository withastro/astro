import assert from 'node:assert';
import { after, before, describe, it } from 'node:test';
import { Position } from '@volar/language-server';
import type { DocumentSymbol } from 'vscode-languageserver-protocol';
import type { LanguageServer } from '../server.ts';
import { getLanguageServer } from '../server.ts';

const source = `<div class="foo">x</div>
<style lang="scss">
@import './missing.scss';
$c: red;
.foo {
	color: $c;
	background: #ff0000;
}
</style>
<style>
.bar {
	color: #00ff00;
}
</style>
`;
const lines = source.split('\n');
const lineOf = (text: string) => lines.findIndex((line) => line.includes(text));
const at = (text: string, offset = 0) =>
	Position.create(lineOf(text), lines[lineOf(text)].indexOf(text) + offset);
const isInScss = (line: number) =>
	line > lineOf('<style lang="scss">') && line < lineOf('</style>');

const setting = 'astro.language-server.exclude-style-languages';

describe('CSS - excludeStyleLanguages', () => {
	let languageServer: LanguageServer;
	let uri: string;

	before(async () => {
		languageServer = await getLanguageServer();
		uri = (await languageServer.openFakeDocument(source, 'astro')).uri;
	});

	after(async () => {
		await languageServer.handle.updateConfiguration({ [setting]: undefined });
	});

	for (const [title, excludeStyleLanguages, expectCss] of [
		['not set', undefined, true],
		['empty list', [], true],
		['scss excluded', ['scss'], false],
	] as const) {
		describe(title, () => {
			before(async () => {
				await languageServer.handle.updateConfiguration({ [setting]: excludeStyleLanguages });
			});

			it(`CSS service ${expectCss ? 'serves' : 'gives nothing in'} scss blocks`, async () => {
				const { handle } = languageServer;

				const hover = await handle.sendHoverRequest(uri, at('color: $c', 1));
				assert.strictEqual(hover !== null, expectCss);

				const completion = await handle.sendCompletionRequest(uri, at('background', 2));
				assert.strictEqual(
					completion?.items.some((item) => item.label === '@extend'),
					expectCss,
				);

				const definition = await handle.sendDefinitionRequest(uri, at('$c;'));
				assert.deepStrictEqual(
					(definition as { targetRange: { start: Position } }[]).map(
						(def) => def.targetRange.start.line,
					),
					expectCss ? [lineOf('$c:')] : [],
				);

				const references = await handle.sendReferencesRequest(uri, at('$c:'), {
					includeDeclaration: true,
				});
				assert.deepStrictEqual(
					references?.map((ref) => ref.range.start.line),
					expectCss ? [lineOf('color: $c'), lineOf('$c:')] : [],
				);

				const renameRange = await handle.sendPrepareRenameRequest(uri, at('$c:'));
				assert.deepStrictEqual(
					renameRange,
					expectCss ? { start: at('$c:'), end: at('$c:', 2) } : null,
				);

				const links = await handle.sendDocumentLinkRequest(uri);
				assert.strictEqual(
					links?.some((link) => link.target?.endsWith('/missing.scss')),
					expectCss,
				);

				const colors = await handle.sendDocumentColorRequest(uri);
				assert.deepStrictEqual(
					colors.map((color) => color.range.start.line).filter(isInScss),
					expectCss ? [lineOf('$c:'), lineOf('background')] : [],
				);

				const foldingRanges = await handle.sendFoldingRangesRequest(uri);
				assert.strictEqual(
					foldingRanges?.some((range) => range.startLine === lineOf('.foo {')),
					expectCss,
				);

				const symbols = (await handle.sendDocumentSymbolRequest(uri)) as DocumentSymbol[];
				assert.deepStrictEqual(
					symbols
						.find((symbol) => symbol.range.start.line === lineOf('<style lang="scss">'))
						?.children?.map((symbol) => symbol.name),
					expectCss ? ['$c', '.foo'] : undefined,
				);
			});

			it('CSS service serves css blocks', async () => {
				const { handle } = languageServer;

				const hover = await handle.sendHoverRequest(uri, at('color: #00ff00', 1));
				assert.notStrictEqual(hover, null);

				const colors = await handle.sendDocumentColorRequest(uri);
				assert.ok(colors.some((color) => color.range.start.line === lineOf('color: #00ff00')));
			});

			it('features that do not come from the CSS service continue to work', async () => {
				const { handle } = languageServer;

				const completion = await handle.sendCompletionRequest(uri, at('background', 2));
				assert.ok(
					completion?.items.some((item) => item.label === 'background-attachment: fixed;'),
					'Emmet completion',
				);

				const hover = await handle.sendHoverRequest(uri, at('div', 1));
				assert.notStrictEqual(hover, null, 'HTML hover');
			});
		});
	}

	it('a change applies to the next request without a restart', async () => {
		const hasScssHover = async () =>
			(await languageServer.handle.sendHoverRequest(uri, at('color: $c', 1))) !== null;

		await languageServer.handle.updateConfiguration({ [setting]: ['scss'] });
		assert.strictEqual(await hasScssHover(), false);
		await languageServer.handle.updateConfiguration({ [setting]: [] });
		assert.strictEqual(await hasScssHover(), true);
	});
});
