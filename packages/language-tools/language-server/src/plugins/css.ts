import type { LanguageServicePlugin, LanguageServicePluginInstance } from '@volar/language-server';
import { create as createCssService } from 'volar-service-css';
import type { TextDocument } from 'vscode-html-languageservice';

/**
 * The CSS service of `volar-service-css`. It gives no results in a document whose language is in
 * the `astro.language-server.exclude-style-languages` setting.
 */
export const create = (): LanguageServicePlugin => {
	const cssPlugin = createCssService();
	return {
		...cssPlugin,
		create(context): LanguageServicePluginInstance {
			const cssPluginInstance = cssPlugin.create(context);

			// Every provider takes the document as the first argument. The `resolve*` methods have no
			// gate, because they act only on results from a provider.
			return Object.fromEntries(
				Object.entries(cssPluginInstance).map(([key, provider]) => [
					key,
					key.startsWith('provide') && typeof provider === 'function'
						? async (document: TextDocument, ...args: unknown[]) => {
								const excludeStyleLanguages = await context.env.getConfiguration?.<unknown>(
									'astro.language-server.exclude-style-languages',
								);
								if (
									Array.isArray(excludeStyleLanguages) &&
									excludeStyleLanguages.includes(document.languageId)
								) {
									return;
								}
								return provider.call(cssPluginInstance, document, ...args);
							}
						: provider,
				]),
			);
		},
	};
};
