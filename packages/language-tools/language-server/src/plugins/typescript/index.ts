import type { LanguageServicePlugin, LanguageServicePluginInstance } from '@volar/language-server';
import { create as createTypeScriptServices } from 'volar-service-typescript';
import { URI } from 'vscode-uri';
import { AstroVirtualCode } from '../../core/index.js';
import { enhancedProvideCodeActions, enhancedResolveCodeAction } from './codeActions.js';
import { enhancedProvideCompletionItems, enhancedResolveCompletionItem } from './completions.js';
import {
	enhancedProvideSemanticDiagnostics,
	getNamedAstroComponentImportDiagnostics,
} from './diagnostics.js';

export const create = (
	ts: typeof import('typescript'),
	options?: {
		disableAutoImportCache: boolean | undefined;
	},
): LanguageServicePlugin[] => {
	const tsServicePlugins = createTypeScriptServices(ts as typeof import('typescript'), {
		disableAutoImportCache: options?.disableAutoImportCache,
	});

	return tsServicePlugins.map<LanguageServicePlugin>((plugin) => {
		if (plugin.name === 'typescript-syntactic') {
			return {
				...plugin,
				create(context): LanguageServicePluginInstance {
					const typeScriptPlugin = plugin.create(context);
					return {
						...typeScriptPlugin,
						async provideDocumentSymbols(document, token) {
							const symbols = await typeScriptPlugin.provideDocumentSymbols!(document, token);
							const decoded = context.decodeEmbeddedDocumentUri(URI.parse(document.uri));
							const root = decoded && context.language.scripts.get(decoded[0])?.generated?.root;
							const label =
								root instanceof AstroVirtualCode
									? root.astroMeta.tsxRanges.renderScopeLabel
									: undefined;
							if (!symbols || !label) return symbols;

							// The render scope holds the frontmatter, so its symbols belong at the top level.
							return symbols.flatMap((symbol) =>
								symbol.selectionRange.start.line === label.start.line &&
								symbol.selectionRange.start.character === label.start.character
									? (symbol.children ?? [])
									: [symbol],
							);
						},
					};
				},
			};
		}
		if (plugin.name === 'typescript-semantic') {
			return {
				...plugin,
				create(context): LanguageServicePluginInstance {
					const typeScriptPlugin = plugin.create(context);
					return {
						...typeScriptPlugin,
						async provideFileRenameEdits(oldUri, newUri, token) {
							const astroConfig = await context.env.getConfiguration?.<{
								updateImportsOnFileMove: { enabled: boolean };
							}>('astro');

							// Check for `false` explicitly, as the default value is `true`, but it might not be set explicitly depending on the editor
							if (astroConfig?.updateImportsOnFileMove.enabled === false) {
								return null;
							}

							return typeScriptPlugin.provideFileRenameEdits!(oldUri, newUri, token);
						},
						async provideCompletionItems(document, position, completionContext, token) {
							const originalCompletions = await typeScriptPlugin.provideCompletionItems!(
								document,
								position,
								completionContext,
								token,
							);
							if (!originalCompletions) return null;

							return enhancedProvideCompletionItems(ts, originalCompletions, document.getText());
						},
						async resolveCompletionItem(item, token) {
							const resolvedCompletionItem = await typeScriptPlugin.resolveCompletionItem!(
								item,
								token,
							);
							if (!resolvedCompletionItem) return item;

							return enhancedResolveCompletionItem(resolvedCompletionItem, context);
						},
						async provideCodeActions(document, range, codeActionContext, token) {
							const originalCodeActions = await typeScriptPlugin.provideCodeActions!(
								document,
								range,
								codeActionContext,
								token,
							);
							if (!originalCodeActions) return null;

							return enhancedProvideCodeActions(originalCodeActions, context);
						},
						async resolveCodeAction(codeAction, token) {
							const resolvedCodeAction = await typeScriptPlugin.resolveCodeAction!(
								codeAction,
								token,
							);
							if (!resolvedCodeAction) return codeAction;

							return enhancedResolveCodeAction(resolvedCodeAction, context);
						},
						async provideDiagnostics(document, token) {
							const decoded = context.decodeEmbeddedDocumentUri(URI.parse(document.uri));
							const sourceScript = decoded && context.language.scripts.get(decoded[0]);
							const root = sourceScript?.generated?.root;

							let tsxLineCount = undefined;
							if (root instanceof AstroVirtualCode && decoded?.[1] === 'tsx') {
								if (!root.hasUsableTSX) return null;

								// We'll use this to filter out diagnostics that are outside the mapped range of the TSX
								tsxLineCount = root.astroMeta.tsxRanges.body.end.line;
							}

							const diagnostics = await typeScriptPlugin.provideDiagnostics!(document, token);
							if (!diagnostics) return null;

							const enhancedDiagnostics = enhancedProvideSemanticDiagnostics(
								diagnostics,
								tsxLineCount,
							);
							if (token.isCancellationRequested) return enhancedDiagnostics;

							const languageService = typeScriptPlugin.provide?.['typescript/languageService']?.();
							const fileName = typeScriptPlugin.provide?.['typescript/documentFileName']?.(
								URI.parse(document.uri),
							);
							if (!languageService || !fileName) return enhancedDiagnostics;

							return [
								...enhancedDiagnostics,
								...getNamedAstroComponentImportDiagnostics(ts, languageService, fileName, document),
							];
						},
					};
				},
			};
		}
		return plugin;
	});
};
