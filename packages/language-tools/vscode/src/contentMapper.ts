import { readFileSync } from 'node:fs';
import mapperPackage from '@astrojs/ts-content-mapper/package.json';
import * as vscode from 'vscode';

const TYPESCRIPT_EXTENSION_ID = 'TypeScriptTeam.native-preview';
export const CONTRIBUTOR_ID = 'astro-build.astro-vscode';

export interface TypeScriptSDK {
	version: string;
	packageJsonPath?: string;
	isCurrent(): boolean;
}

export interface TypeScriptExtensionApi {
	onLanguageServerInitialized(listener: (sdk: TypeScriptSDK) => unknown): vscode.Disposable;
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

export interface ContentMapperOptions {
	mapperPath: string;
	onDidChange: (typescriptHandlesAstroFiles: boolean) => void;
	contentMappersEnabled?: () => boolean;
	settleDelay?: number;
}

const USE_TSGO_SETTINGS = ['js/ts.experimental.useTsgo', 'typescript.experimental.useTsgo'];

// The 7.1 extension can drive a workspace TypeScript 7.0 server, which has no content mapper support.
export function supportsContentMappers({ version, packageJsonPath }: TypeScriptSDK): boolean {
	let match = /^(\d+)\.(\d+)/.exec(version);
	if (!match && packageJsonPath) {
		try {
			match = /^(\d+)\.(\d+)/.exec(JSON.parse(readFileSync(packageJsonPath, 'utf-8')).version);
		} catch {}
	}
	if (!match) return version === 'local';
	const [major, minor] = [Number(match[1]), Number(match[2])];
	return major > 7 || (major === 7 && minor >= 1);
}

// Covering inferred projects means TypeScript 7 owns every `.astro` file, whatever the tsconfig says.
export function registerContentMapper(
	api: TypeScriptExtensionApi,
	{
		mapperPath,
		onDidChange,
		contentMappersEnabled = () =>
			vscode.workspace.getConfiguration('js/ts').get('contentMappers.enabled') !== false,
		settleDelay = 1000,
	}: ContentMapperOptions,
): vscode.Disposable {
	let sdk: TypeScriptSDK | undefined;
	let handled = false;
	let settleTimer: ReturnType<typeof setTimeout> | undefined;

	const update = () => {
		const next = !!sdk?.isCurrent() && supportsContentMappers(sdk) && contentMappersEnabled();
		if (next === handled) return;
		handled = next;
		onDidChange(handled);
	};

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
			update();
		}),
		// Turning TypeScript 7 off stops its server without an event, after the extension's own debounce.
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (!USE_TSGO_SETTINGS.some((setting) => event.affectsConfiguration(setting))) return;
			clearTimeout(settleTimer);
			settleTimer = setTimeout(update, settleDelay);
		}),
	];

	return new vscode.Disposable(() => {
		clearTimeout(settleTimer);
		for (const disposable of disposables) disposable.dispose();
	});
}

export async function activateContentMapper(
	context: vscode.ExtensionContext,
	onDidChange: (typescriptHandlesAstroFiles: boolean) => void,
): Promise<void> {
	const extension = vscode.extensions.getExtension<TypeScriptExtensionApi>(TYPESCRIPT_EXTENSION_ID);
	if (!extension) return;

	try {
		const api = await extension.activate();
		if (!api) return;
		context.subscriptions.push(
			registerContentMapper(api, {
				mapperPath: context.asAbsolutePath('dist/contentMapper/server.js'),
				onDidChange,
			}),
		);
	} catch (error) {
		console.error('Failed to register the Astro content mapper with TypeScript 7:', error);
	}
}
