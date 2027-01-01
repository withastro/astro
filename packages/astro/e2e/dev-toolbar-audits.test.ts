import { expect } from '@playwright/test';
import { type DevServer, testFactory } from './test-utils.ts';

const test = testFactory(import.meta.url, {
	root: './fixtures/dev-toolbar/',
});

let devServer: DevServer;

test.beforeAll(async ({ astro }) => {
	devServer = await astro.startDevServer();
});

test.afterAll(async () => {
	await devServer.stop();
});

test.describe('Dev Toolbar - Audits', () => {
	test('groups findings by element and recognizes context-dependent roles', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/audit-role-context'));
		const toolbar = page.locator('astro-dev-toolbar');
		await toolbar.getByRole('button', { name: 'Audit', exact: true }).click();
		const article = toolbar.locator('[data-audit-code~="a11y-accesskey"]');
		await expect(article).toHaveCount(1);
		await article.focus();
		const tooltip = article.locator('astro-dev-toolbar-tooltip');
		await expect(tooltip).toContainText('Avoid using `accesskey`');
		await expect(tooltip).toContainText(
			'Interactive ARIA role used on non-interactive HTML element',
		);
		await expect(toolbar.locator('[data-audit-code~="a11y-no-redundant-roles"]')).toHaveCount(2);
		const unsupported = toolbar.locator('[data-audit-code~="a11y-role-supports-aria-props"]');
		await expect(unsupported.locator('astro-dev-toolbar-tooltip')).toContainText([
			'section element has ARIA attributes that are not supported by its role (generic): aria-checked',
			'img element has ARIA attributes that are not supported by its role (image): aria-checked',
			'img element has ARIA attributes that are not supported by its role (presentation): aria-checked',
		]);
		const comboboxWarnings = toolbar
			.locator('[data-audit-code~="a11y-role-has-required-aria-props"]')
			.filter({ hasText: '(combobox)' });
		await expect(comboboxWarnings).toHaveCount(1);
		await expect(comboboxWarnings).toContainText('div element is missing required attributes');
		const choice = page.getByRole('menuitemcheckbox', { name: 'Choice' });
		await expect(choice).toBeChecked();
		await choice.evaluate((el) => el.removeAttribute('role'));
		await expect(choice).toHaveCount(0);
	});

	for (const content of ['button', 'text']) {
		test(`shows grouped timing findings on a boxless island with ${content}`, async ({
			page,
			astro,
		}) => {
			await page.goto(astro.resolveUrl('/xray-client-only'));
			await expect(page.getByRole('button', { name: 'Show content' })).toBeVisible();
			const island = page.locator('astro-island');
			await island.evaluate((el, textOnly) => {
				el.setAttribute('server-render-time', '600');
				el.removeAttribute('client-render-time');
				if (textOnly) el.textContent = 'Text-only island';
			}, content === 'text');
			const toolbar = page.locator('astro-dev-toolbar');
			await toolbar.getByRole('button', { name: 'Audit', exact: true }).click();
			await expect(
				toolbar.locator('[data-audit-code~="perf-slow-component-server-render"]'),
			).toBeVisible();
			await island.evaluate((el) => el.setAttribute('client-render-time', '700'));
			const highlight = toolbar.locator(
				'[data-audit-code~="perf-slow-component-server-render"][data-audit-code~="perf-slow-component-client-hydration"]',
			);
			await expect(highlight).toBeVisible();
			await highlight.focus();
			const tooltip = highlight.locator('astro-dev-toolbar-tooltip');
			await expect(tooltip).toContainText('render on the server (600.00 ms)');
			await expect(tooltip).toContainText('hydrate on the client (700.00 ms)');
		});
	}

	test('can warn about perf issues', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/audits-perf'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');

		await expect(auditHighlights).toHaveCount(2);

		for (const auditHighlight of await auditHighlights.all()) {
			await expect(auditHighlight).toBeVisible();

			const auditCode = (await auditHighlight.getAttribute('data-audit-code'))!;
			expect(auditCode.startsWith('perf-')).toBe(true);

			await auditHighlight.hover();
			const auditHighlightTooltip = auditHighlight.locator('astro-dev-toolbar-tooltip');
			await expect(auditHighlightTooltip).toBeVisible();
		}

		// Toggle app off
		await appButton.click();
	});

	test('does not warn about perf issue for below the fold image after mutation when body is unscrollable', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/audits-perf-body-unscrollable'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');

		await expect(auditHighlights).toHaveCount(1);

		await page.click('body');

		let consolePromise = page.waitForEvent('console');
		await page.locator('#mutation-button').click();
		await consolePromise;

		await appButton.click();

		await expect(auditHighlights).toHaveCount(1);
	});

	test('does not warn about perf issue for below the fold image in relative container', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/audits-perf-relative'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');

		await expect(auditHighlights).toHaveCount(0);
	});

	test('can warn about perf issue for below the fold image in absolute container', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/audits-perf-absolute'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');

		await expect(auditHighlights).toHaveCount(1);
	});

	test('does not warn about image inside framework component', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/audits-perf-framework'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');

		// Should only warn about the raw <img>, not the one inside the Preact component
		await expect(auditHighlights).toHaveCount(1);

		const auditCode = await auditHighlights.first().getAttribute('data-audit-code');
		expect(auditCode).toBe('perf-use-image-component');
	});

	test('does not fetch a loaded image again to read its size', async ({ page, astro }) => {
		// Fetching an image again freezes an animated SVG's CSS animations in WebKit
		const fetches: string[] = [];
		page.on('request', (request) => {
			if (request.resourceType() === 'fetch' && request.url().endsWith('/the-future.jpg')) {
				fetches.push(request.url());
			}
		});

		await page.goto(astro.resolveUrl('/audits-perf-loaded-image'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');

		await expect(auditHighlights).toHaveCount(1);
		expect(await auditHighlights.first().getAttribute('data-audit-code')).toBe(
			'perf-use-image-component',
		);
		expect(fetches).toEqual([]);
	});

	test('does not fetch a lazy image to read its size', async ({ page, astro }) => {
		const fetches: string[] = [];
		page.on('request', (request) => {
			if (request.resourceType() === 'fetch' && request.url().includes('/the-future.jpg')) {
				fetches.push(request.url());
			}
		});

		await page.goto(astro.resolveUrl('/audits-perf-lazy-image'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');

		// Only the image above the fold is measured, the one below the fold hasn't loaded
		await expect(auditHighlights).toHaveCount(1);
		await expect(auditHighlights).toHaveAttribute(
			'data-audit-code',
			'perf-use-image-component perf-use-loading-eager',
		);
		expect(fetches).toEqual([]);
	});

	test('can handle mutations', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/audits-mutations'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');
		const auditWindow = auditCanvas.locator('astro-dev-toolbar-audit-window');
		const auditCards = auditWindow.locator('astro-dev-toolbar-audit-list-item');
		await expect(auditHighlights).toHaveCount(1);
		await expect(auditCards).toHaveCount(1);

		await page.click('body');

		const badButton = page.locator('#bad-button');

		let consolePromise = page.waitForEvent('console');
		await badButton.click();
		await consolePromise;

		await appButton.click();
		await expect(auditHighlights).toHaveCount(2);
		await expect(auditCards).toHaveCount(2);
	});

	test('multiple changes only result in one audit update', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		await page.evaluate(() => {
			localStorage.setItem(
				'astro:dev-toolbar:settings',
				JSON.stringify({
					verbose: true,
				}),
			);
		});

		await page.goto(astro.resolveUrl('/audits-mutations'));

		const logs: string[] = [];
		page.on('console', (msg) => {
			logs.push(msg.text());
		});

		const badButton = page.locator('#bad-button');

		let consolePromise = page.waitForEvent('console', (msg) =>
			msg.text().includes('Rerunning audit lints'),
		);
		await badButton.click({ clickCount: 5 });
		await consolePromise;

		await page.click('body');

		expect(
			logs.filter((log) => log.includes('Rerunning audit lints because the DOM has been updated'))
				.length === 1,
		).toBe(true);
	});

	test('handle mutations properly during view transitions', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		await page.evaluate(() => {
			localStorage.setItem(
				'astro:dev-toolbar:settings',
				JSON.stringify({
					verbose: true,
				}),
			);
		});

		await page.goto(astro.resolveUrl('/audits-mutations'));

		const logs: string[] = [];
		page.on('console', (msg) => {
			logs.push(msg.text());
		});

		const linkToOtherPage = page.locator('#link-to-2');
		let consolePromise = page.waitForEvent('console');
		await linkToOtherPage.click();
		await consolePromise;

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');

		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');
		await expect(auditHighlights).toHaveCount(1);

		await page.click('body');

		const badButton = page.locator('#bad-button-2');

		consolePromise = page.waitForEvent('console');
		await badButton.click();
		await consolePromise;

		await appButton.click();
		await expect(auditHighlights).toHaveCount(2);

		// Make sure we only reran audits once
		expect(
			logs.filter((log) => log.includes('Rerunning audit lints because the DOM has been updated'))
				.length === 1,
		).toBe(true);
	});

	test('does not warn for non-interactive element', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/a11y-exceptions'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');

		const count = await auditHighlights.count();
		expect(count).toEqual(0);
	});

	test('only warns about non-negative `tabindex` on non-interactive elements', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/a11y-tabindex'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');

		await expect(auditHighlights).toHaveCount(1);

		const tooltip = auditHighlights.first().locator('astro-dev-toolbar-tooltip');
		await expect(tooltip).toContainText('section elements should not have `tabindex` attribute');
	});

	test('does not warn about label with valid labelable elements', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/a11y-labelable'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');

		const count = await auditHighlights.count();
		expect(count).toEqual(0);
	});

	test('does not warn about hidden or aria-hidden anchors but still warns for hidden text', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/a11y-hidden-anchor'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const missingContentHighlights = auditCanvas.locator(
			'astro-dev-toolbar-highlight[data-audit-code="a11y-missing-content"]',
		);

		await expect(missingContentHighlights).toHaveCount(1);
	});

	test('warns about elements whose explicit role matches their implicit ARIA role', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/a11y-redundant-roles'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const highlights = auditCanvas.locator(
			'astro-dev-toolbar-highlight[data-audit-code~="a11y-no-redundant-roles"]',
		);

		// nav[role=navigation], main[role=main], button[role=button], h1[role=heading],
		// input[type=checkbox][role=checkbox], input[type=submit][role=button],
		// a[href][role=link], input[role=textbox],
		// img[alt="photo"][role=image], aside[role=complementary],
		// article > aside[aria-label][role=complementary], section[aria-label][role=region]
		await expect(highlights).toHaveCount(13);
	});

	test('does not warn about ul/ol/li exceptions, conditional implicit roles, or non-redundant roles', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/a11y-redundant-roles-valid'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const highlights = auditCanvas.locator(
			'astro-dev-toolbar-highlight[data-audit-code~="a11y-no-redundant-roles"]',
		);

		// ul/ol[role=list], li[role=listitem]: exempt (CSS list-style:none workaround)
		// nav[role=banner], button[role=link], input[type=text][role=combobox]: non-implicit roles
		// a (no href)[role=link]: no implicit role without href
		// img[alt=""][role=img]: decorative image has no implicit role
		// article > aside (no name)[role=complementary]: nested aside without accessible name has no implicit role
		// section (no name)[role=region]: section without accessible name has no implicit role
		await expect(highlights).toHaveCount(0);
	});
});
