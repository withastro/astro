import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LanguageServerHandle } from '@volar/test-utils';
import { startLanguageServer } from '@volar/test-utils';
import * as protocol from 'vscode-languageserver-protocol/node';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import { URI } from 'vscode-uri';
import { fixtureDir } from './test-utils.ts';

let serverHandle: LanguageServerHandle | undefined;
let initializeResult: protocol.InitializeResult | undefined;

export type LanguageServer = {
	handle: LanguageServerHandle;
	initializeResult: protocol.InitializeResult;
	openFakeDocument: (content: string, languageId: string) => Promise<TextDocument>;
};

export async function getLanguageServer(): Promise<LanguageServer> {
	if (!serverHandle) {
		serverHandle = startLanguageServer(
			path.resolve('./bin/nodeServer.js'),
			fileURLToPath(new URL('./fixture', import.meta.url)),
		);

		initializeResult = await serverHandle.initialize(
			URI.file(fileURLToPath(new URL('./fixture', import.meta.url))).toString(),
			{
				typescript: {
					tsdk: path.join(
						path.dirname(fileURLToPath(import.meta.url)),
						'../',
						'node_modules',
						'typescript',
						'lib',
					),
				},
				contentIntellisense: true,
			},
			{
				textDocument: {
					codeAction: {
						codeActionLiteralSupport: {
							codeActionKind: { valueSet: ['source.organizeImports', 'quickfix'] },
						},
						dataSupport: true,
						resolveSupport: { properties: ['edit'] },
					},
					definition: {
						linkSupport: true,
					},
				},
				workspace: {
					// Needed for tests that use didChangeWatchedFiles
					didChangeWatchedFiles: {},
					// With this capability, the server caches settings until `workspace/didChangeConfiguration`, as it does with VS Code
					didChangeConfiguration: {},
					configuration: true,
				},
			},
		);
		// Ensure that our first test does not suffer from a TypeScript overhead
		await serverHandle.sendCompletionRequest(
			'file://doesnt-exists',
			protocol.Position.create(0, 0),
		);
	}

	if (!initializeResult || !serverHandle) {
		throw new Error('Server not initialized');
	}

	return {
		handle: serverHandle,
		initializeResult: initializeResult,
		openFakeDocument: async (content: string, languageId: string) => {
			const hash = createHash('sha256').update(content).digest('base64url');
			// The path must live inside the fixture directory so that TypeScript's
			// module resolution can walk up to `fixture/node_modules/astro/jsx-runtime.d.ts`
			// when resolving the `@jsxImportSource astro` pragma in the generated TSX.
			// Under TS6, an unresolvable pragma cascades into TS7026 errors on every
			// intrinsic JSX element (`<div>`, `<script>`, ...).
			const uri = URI.file(path.join(fixtureDir, `does-not-exists-${hash}-.astro`)).toString();
			const textDocument = await serverHandle!.openInMemoryDocument(uri, languageId, content);

			return textDocument;
		},
	};
}
