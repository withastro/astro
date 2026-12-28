import { expect } from '@playwright/test';
import { type DevServer, getErrorOverlayContent, testFactory } from './test-utils.ts';

const test = testFactory(import.meta.url, {
	root: './fixtures/errors/',
	// Only test the error overlay, don't print to console
	vite: {
		logLevel: 'silent',
	},
});

let devServer: DevServer;

test.beforeAll(async ({ astro }) => {
	devServer = await astro.startDevServer();
});

test.afterAll(async ({ astro }) => {
	await devServer.stop();
	astro.resetAllFiles();
});

test.describe('Error display', () => {
	test('copy stack trace control is a named button that works with the keyboard', async ({
		page,
		astro,
	}) => {
		// Stub the clipboard so the test doesn't depend on system clipboard permissions
		await page.addInitScript(() => {
			Object.defineProperty(navigator, 'clipboard', {
				value: {
					writeText: async (text: string) => {
						(window as any).copiedText = text;
					},
				},
			});
		});
		await page.goto(astro.resolveUrl('/react-window'));
		const overlay = page.locator('vite-error-overlay');
		const button = overlay.getByRole('button', { name: 'Copy stack trace' });
		await button.focus();
		await expect(button).toBeFocused();

		await page.keyboard.press('Enter');

		const copiedText = await page.evaluate(() => (window as any).copiedText);
		expect(copiedText).toBeTruthy();
		await expect(overlay.locator('#stack-content')).toHaveText(copiedText);
	});

	test('explains why window is unavailable when rendering a React component', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/react-window'));
		const message = page.locator('vite-error-overlay #message-content');
		await expect(message).toContainText('browser-specific globals like window or document');
		await expect(message).toContainText('use the client:only hydration directive');
	});

	test('detect syntax errors in template', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/astro-syntax-error'), { waitUntil: 'networkidle' });

		const message = (await getErrorOverlayContent(page)).message;
		expect(message).toMatch(/Unexpected ("while"|token)/);

		await Promise.all([
			// Wait for page reload
			page.waitForNavigation(),
			// Edit the component file
			await astro.editFile(
				'./src/pages/astro-syntax-error.astro',
				() => `<h1>No syntax error</h1>`,
			),
		]);

		expect(await page.locator('vite-error-overlay').count()).toEqual(0);
	});

	test('shows useful error when frontmatter import is not found', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/import-not-found'), { waitUntil: 'networkidle' });

		const message = (await getErrorOverlayContent(page)).message;
		expect(message).toMatch('Could not import ../abc.astro');

		await Promise.all([
			// Wait for page reload
			page.waitForNavigation(),
			// Edit the component file
			astro.editFile('./src/pages/import-not-found.astro', () => `<h1>No import error</h1>`),
		]);

		expect(await page.locator('vite-error-overlay').count()).toEqual(0);
	});

	test('shows correct file path when a page has an error', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/import-not-found'), { waitUntil: 'networkidle' });

		const { fileLocation, absoluteFileLocation } = await getErrorOverlayContent(page);
		const absoluteFileUrl = 'file://' + absoluteFileLocation.replace(/:\d+:\d+$/, '');
		const fileExists = astro.pathExists(absoluteFileUrl);

		expect(fileExists).toBeTruthy();
		expect(fileLocation).toMatch(/^pages\/import-not-found\.astro/);
	});

	// NOTE: It's not possible to detect some JSX components if they have errors because
	// their renderers' check functions run the render directly, and if a runtime error is
	// thrown, it assumes that it's simply not that renderer's component and skips it
	test('shows correct file path when a component has an error', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/vue-runtime-error'), { waitUntil: 'networkidle' });

		const { fileLocation, absoluteFileLocation } = await getErrorOverlayContent(page);
		const absoluteFileUrl = 'file://' + absoluteFileLocation.replace(/:\d+:\d+$/, '');
		const fileExists = astro.pathExists(absoluteFileUrl);

		expect(fileExists).toBeTruthy();
		expect(fileLocation).toMatch(/^vue\/VueRuntimeError.vue/);
	});

	test('shows correct line when a style preprocess has an error', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/astro-sass-error'), { waitUntil: 'networkidle' });

		const { fileLocation, absoluteFileLocation } = await getErrorOverlayContent(page);
		const absoluteFileUrl = 'file://' + absoluteFileLocation.replace(/:\d+:\d+$/, '');

		const fileExists = astro.pathExists(absoluteFileUrl);
		expect(fileExists).toBeTruthy();

		const fileContent = await astro.readFile(absoluteFileUrl);
		const lineNumber = Number(/:(\d+):\d+$/.exec(absoluteFileLocation!)![1]);
		const highlightedLine = fileContent.split('\n')[lineNumber - 1];
		expect(highlightedLine).toContain(`@use '../styles/inexistent' as *;`);

		expect(fileLocation).toMatch(/^pages\/astro-sass-error.astro/);
	});

	test('framework errors recover when fixed', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/svelte-syntax-error'), { waitUntil: 'networkidle' });

		const message = (await getErrorOverlayContent(page)).message;
		expect(message).toMatch('</div> attempted to close an element that was not open');

		await Promise.all([
			// Wait for page reload
			page.waitForNavigation(),
			// Edit the component file
			astro.editFile(
				'./src/components/svelte/SvelteSyntaxError.svelte',
				() => `<h1>No mismatch</h1>`,
			),
		]);

		expect(await page.locator('vite-error-overlay').count()).toEqual(0);
	});

	test('can handle DomException errors', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/dom-exception'), { waitUntil: 'networkidle' });
		const message = (await getErrorOverlayContent(page)).message;
		expect(message).toMatch('The operation was aborted due to timeout');
	});

	test('properly highlight the line with the error', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/import-not-found'), { waitUntil: 'networkidle' });

		const codeFrame = (await getErrorOverlayContent(page)).codeFrame!;
		const codeFrameContent = await codeFrame.innerHTML();
		expect(codeFrameContent).toContain('error-line');
	});

	test('copy stack trace to clipboard', async ({ page, astro, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.goto(astro.resolveUrl('/astro-runtime-error'), { waitUntil: 'networkidle' });

		const copyButton = (await getErrorOverlayContent(page)).copyButton!;

		expect(copyButton).toBeTruthy();

		const originalIcon = await copyButton.innerHTML();
		expect(originalIcon).toContain('icon-tabler-copy');

		await copyButton.click();

		// Wait for the copy action to complete
		await page.waitForTimeout(100);

		const clipboardContent = await page.evaluate(() => navigator.clipboard.readText());
		expect(clipboardContent).toBeTruthy();
		expect(clipboardContent.length).toBeGreaterThan(0);

		const updatedIcon = await copyButton.innerHTML();
		expect(updatedIcon).toContain('icon-tabler-check');

		// Wait for icon to reset (2 seconds + 200ms buffer)
		await page.waitForTimeout(2200);

		const resetIcon = await copyButton.innerHTML();
		expect(resetIcon).toContain('icon-tabler-copy');
	});
});
