import mapperPackage from '@astrojs/ts-content-mapper/package.json';
import * as vscode from 'vscode';

const TYPESCRIPT_EXTENSION_ID = 'TypeScriptTeam.native-preview';
export const CONTRIBUTOR_ID = 'astro-build.astro-vscode';

/** The parts of the TypeScript 7 extension API (`typescript/vscode`) that Astro uses. */
export interface TypeScriptExtensionApi {
	onLanguageServerInitialized(
		listener: (sdk: { isCurrent(): boolean }) => unknown,
	): vscode.Disposable;
	registerContentMappers(
		contributorId: string,
		contributions: readonly {
			extensions: readonly string[];
			inferredProjectContribution: {
				manifest: { name: string; version: string; exec: readonly string[] };
			};
		}[],
	): vscode.Disposable;
}

export interface ContentMapperRegistration extends vscode.Disposable {
	/** Whether TypeScript 7 currently provides TypeScript features for `.astro` files. */
	typescriptHandlesAstroFiles(): boolean;
}

export interface ContentMapperOptions {
	/** Absolute path to the bundled content mapper server. */
	mapperPath: string;
	/** Called when `typescriptHandlesAstroFiles()` may have changed. */
	onDidChange: () => void;
	contentMappersEnabled?: () => boolean;
}

// TypeScript applies `js/ts.*` changes after a debounce, by restarting or stopping its server.
// Restarts fire `onLanguageServerInitialized`; stops have no event, so check again once it is done.
const SETTINGS_SETTLE_DELAY = 1000;

/**
 * Registers the bundled Astro content mapper for `.astro` files outside of projects that configure
 * one. With it, TypeScript 7 handles every `.astro` file whenever its server runs with content
 * mappers enabled, so ownership does not depend on the workspace's tsconfig files.
 */
export function registerContentMapper(
	api: TypeScriptExtensionApi,
	{
		mapperPath,
		onDidChange,
		contentMappersEnabled = () =>
			vscode.workspace.getConfiguration('js/ts').get('contentMappers.enabled') !== false,
	}: ContentMapperOptions,
): ContentMapperRegistration {
	let sdk: { isCurrent(): boolean } | undefined;
	let settleTimer: ReturnType<typeof setTimeout> | undefined;

	const disposables = [
		api.registerContentMappers(CONTRIBUTOR_ID, [
			{
				extensions: ['.astro'],
				inferredProjectContribution: {
					// TypeScript runs `node` with the extension host's Node.js binary.
					manifest: {
						name: mapperPackage.name,
						version: mapperPackage.version,
						exec: ['node', mapperPath],
					},
				},
			},
		]),
		api.onLanguageServerInitialized((current) => {
			sdk = current;
			onDidChange();
		}),
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (!event.affectsConfiguration('js/ts') && !event.affectsConfiguration('typescript')) return;
			clearTimeout(settleTimer);
			settleTimer = setTimeout(onDidChange, SETTINGS_SETTLE_DELAY);
		}),
	];

	return {
		typescriptHandlesAstroFiles: () => sdk?.isCurrent() === true && contentMappersEnabled(),
		dispose() {
			clearTimeout(settleTimer);
			for (const disposable of disposables) disposable.dispose();
		},
	};
}

/** Activates TypeScript 7, if installed, and registers the Astro content mapper with it. */
export async function activateContentMapper(
	context: vscode.ExtensionContext,
	onDidChange: () => void,
): Promise<ContentMapperRegistration | undefined> {
	const extension = vscode.extensions.getExtension<TypeScriptExtensionApi>(TYPESCRIPT_EXTENSION_ID);
	if (!extension) return undefined;

	try {
		const registration = registerContentMapper(await extension.activate(), {
			mapperPath: context.asAbsolutePath('dist/contentMapper/server.js'),
			onDidChange,
		});
		context.subscriptions.push(registration);
		return registration;
	} catch (error) {
		console.error('Failed to register the Astro content mapper with TypeScript 7:', error);
		return undefined;
	}
}
