import 'mocha';
import path from 'node:path';
import * as vscode from 'vscode';

suite('Extension Test Suite', () => {
	// TypeScript takes a while to wake up and there's unfortunately no good way to wait for it
	async function waitForTS<T>(
		command: string,
		commandArgs: unknown[],
		condition: (result: T) => boolean,
	): Promise<T> {
		const deadline = Date.now() + 40_000;
		while (Date.now() < deadline) {
			const commandResult = await vscode.commands.executeCommand<T>(command, ...commandArgs);
			if (commandResult && condition(commandResult)) {
				return commandResult;
			}
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		throw new Error(
			`TypeScript plugin never started or condition never resolved for command ${command}`,
		);
	}

	test('can find references inside Astro files', async () => {
		const doc = await vscode.workspace.openTextDocument(
			vscode.Uri.file(path.join(__dirname, '../fixtures/script.ts')),
		);

		await waitForTS<vscode.Location[]>(
			'vscode.executeReferenceProvider',
			[doc.uri, new vscode.Position(0, 18)],
			(result) => result.some((ref) => ref.uri.path.endsWith('/MyAstroComponent.astro')),
		);
	}).timeout(50000);

	test('can get completions for Astro components', async () => {
		const doc = await vscode.workspace.openTextDocument(
			vscode.Uri.file(path.join(__dirname, '../fixtures/script.ts')),
		);

		await waitForTS<vscode.CompletionList>(
			'vscode.executeCompletionItemProvider',
			[doc.uri, new vscode.Position(4, 12)],
			(result) => result.items.some((item) => item.insertText === 'MyAstroComponent'),
		);
	}).timeout(50000);

	test('can get implementations inside Astro files', async () => {
		const doc = await vscode.workspace.openTextDocument(
			vscode.Uri.file(path.join(__dirname, '../fixtures/script.ts')),
		);

		await waitForTS<vscode.Location[]>(
			'vscode.executeImplementationProvider',
			[doc.uri, new vscode.Position(6, 15)],
			(result) => result.some((impl) => impl.uri.path.endsWith('/MyAstroComponent.astro')),
		);
	}).timeout(50000);
});
