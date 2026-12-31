import assert from 'node:assert';
import path from 'node:path';
import { afterEach, before, describe, it } from 'node:test';
import type { FullDocumentDiagnosticReport } from '@volar/language-server';
import { DiagnosticSeverity, Position } from '@volar/language-server';
import { URI } from 'vscode-uri';
import { getLanguageServer, type LanguageServer } from '../server.ts';
import { fixtureDir } from '../test-utils.ts';

describe('Content Intellisense - Diagnostics', {
	skip: Number.parseInt(process.versions.node) === 20,
}, async () => {
	let languageServer: LanguageServer;
	const uri = URI.file(path.join(fixtureDir, 'src/content/caching/caching.md')).toString();

	before(async () => {
		languageServer = await getLanguageServer();
	});

	afterEach(() => languageServer.handle.closeTextDocument(uri));

	it('Report errors for missing entries in frontmatter', async () => {
		const document = await languageServer.handle.openInMemoryDocument(
			uri,
			'markdown',
			'---\ndescription: Hello\n---\n',
		);
		const diagnostics = (await languageServer.handle.sendDocumentDiagnosticRequest(
			document.uri,
		)) as FullDocumentDiagnosticReport;

		assert.strictEqual(diagnostics.items.length, 1);

		const firstDiagnostic = diagnostics.items[0];

		// The data is not super relevant to the test, so we'll throw it out.
		delete firstDiagnostic.data;

		assert.deepStrictEqual(firstDiagnostic, {
			code: 0,
			message: 'Missing property "title".',
			range: {
				start: Position.create(0, 0),
				end: Position.create(2, 3),
			},
			severity: DiagnosticSeverity.Error,
			source: 'astro',
		});
	});

	it('Report errors for invalid types in frontmatter', async () => {
		const document = await languageServer.handle.openInMemoryDocument(
			uri,
			'markdown',
			'---\ntitle: 0\n---\n',
		);
		const diagnostics = (await languageServer.handle.sendDocumentDiagnosticRequest(
			document.uri,
		)) as FullDocumentDiagnosticReport;

		assert.strictEqual(diagnostics.items.length, 1);

		const firstDiagnostic = diagnostics.items[0];

		delete firstDiagnostic.data;

		assert.deepStrictEqual(firstDiagnostic, {
			code: 0,
			message: 'Incorrect type. Expected "string".',
			range: {
				start: Position.create(1, 7),
				end: Position.create(1, 8),
			},
			severity: DiagnosticSeverity.Error,
			source: 'astro',
		});
	});

	it('Report error for missing frontmatter', async () => {
		const document = await languageServer.handle.openInMemoryDocument(
			uri,
			'markdown',
			'Missing frontmatter\n',
		);
		const diagnostics = (await languageServer.handle.sendDocumentDiagnosticRequest(
			document.uri,
		)) as FullDocumentDiagnosticReport;

		assert.strictEqual(diagnostics.items.length, 1);

		const firstDiagnostic = diagnostics.items[0];

		delete firstDiagnostic.data;

		assert.deepStrictEqual(firstDiagnostic, {
			message: 'Frontmatter is required for this file.',
			range: {
				start: Position.create(0, 0),
				end: Position.create(0, 0),
			},
			severity: DiagnosticSeverity.Error,
		});
	});
});
