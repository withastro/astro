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

test.describe('Dev Toolbar', () => {
	for (const query of ['', '?open-on-init']) {
		test(`opens a custom app before idle initialization${query}`, async ({ page, astro }) => {
			await page.addInitScript(() => {
				window.requestIdleCallback = () => 0;
			});
			await page.goto(astro.resolveUrl(`/xray-no-islands${query}`));
			const toolbar = page.locator('astro-dev-toolbar');
			await toolbar.getByRole('button', { name: 'My Plugin', exact: true }).click();
			await expect(
				toolbar.locator(
					'astro-dev-toolbar-app-canvas[data-app-id="my-plugin"] astro-dev-toolbar-window',
				),
			).toBeVisible();
		});
	}

	test('a background initializer preserves a pending app selection', async ({ page, astro }) => {
		await page.addInitScript(() => {
			const requestIdle = window.requestIdleCallback.bind(window);
			window.requestIdleCallback = (callback) => {
				window.addEventListener('start-idle', () => requestIdle(callback), { once: true });
				return 0;
			};
		});
		await page.goto(astro.resolveUrl('/xray-no-islands?delay-init&background-open'));
		const toolbar = page.locator('astro-dev-toolbar');
		await toolbar.getByRole('button', { name: 'My Plugin', exact: true }).click();
		await page.evaluate(() => window.dispatchEvent(new Event('start-idle')));
		const background = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="veto-close"]');
		await expect(background).toContainText('Requested open');
		await page.evaluate(() => window.dispatchEvent(new Event('finish-app-init')));
		await expect(toolbar.locator('astro-dev-toolbar-app-canvas[data-active]')).toHaveAttribute(
			'data-app-id',
			'my-plugin',
		);
	});

	test('a self-opening app respects the active app’s close veto', async ({ page, astro }) => {
		await page.addInitScript(() => {
			window.requestIdleCallback = () => 0;
		});
		await page.goto(astro.resolveUrl('/xray-no-islands?open-on-init'));
		const toolbar = page.locator('astro-dev-toolbar');
		await toolbar.locator('button[data-app-id="veto-close"]').click();
		await toolbar.getByRole('button', { name: 'My Plugin', exact: true }).click();
		await expect(
			toolbar.locator('[data-app-id="my-plugin"] astro-dev-toolbar-window'),
		).toContainText('Hello from the server!');
		const active = toolbar.locator('astro-dev-toolbar-app-canvas[data-active]');
		await expect(active).toHaveCount(1);
		await expect(active).toHaveAttribute('data-app-id', 'veto-close');
	});

	test('a close request cancels a switch awaiting confirmation', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/xray-no-islands?confirm-close'));
		const toolbar = page.locator('astro-dev-toolbar');
		await toolbar.locator('button[data-app-id="veto-close"]').click();
		await toolbar.getByRole('button', { name: 'My Plugin', exact: true }).click();
		const confirm = toolbar.getByRole('button', { name: 'Allow close' });
		await expect(confirm).toBeVisible();
		await page.evaluate(() => window.dispatchEvent(new Event('cancel-app-open')));
		await confirm.click();
		const active = toolbar.locator('astro-dev-toolbar-app-canvas[data-active]');
		await expect(active).toHaveCount(1);
		await expect(active).toHaveAttribute('data-app-id', 'veto-close');
	});

	for (const cancel of ['Escape', 'A second click']) {
		test(`${cancel} cancels opening an app during initialization`, async ({ page, astro }) => {
			await page.goto(astro.resolveUrl('/xray-no-islands?delay-init&open-on-init'));
			const toolbar = page.locator('astro-dev-toolbar');
			const button = toolbar.getByRole('button', { name: 'My Plugin', exact: true });
			await button.click();
			if (cancel === 'Escape') await page.keyboard.press('Escape');
			else await button.click();
			await page.evaluate(() => window.dispatchEvent(new Event('finish-app-init')));
			const canvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="my-plugin"]');
			await expect(canvas.locator('astro-dev-toolbar-window')).toContainText(
				'Hello from the server!',
			);
			await expect(canvas).not.toHaveAttribute('data-active', '');
		});
	}

	test('inspects a client:only island after hydration and root replacement', async ({
		page,
		astro,
	}) => {
		const { promise, resolve } = Promise.withResolvers<void>();
		await page.route('**/components/DeferredContent*', async (route) => {
			await promise;
			await route.continue();
		});
		try {
			await page.goto(astro.resolveUrl('/xray-client-only'), { waitUntil: 'domcontentloaded' });
			const toolbar = page.locator('astro-dev-toolbar');
			await toolbar.getByRole('button', { name: 'Inspect', exact: true }).click();
			const highlights = toolbar.locator('astro-dev-toolbar-highlight');
			await expect(page.locator('astro-island[ssr]')).toHaveCount(1);
			await expect(page.getByRole('button', { name: 'Loading' })).toBeVisible();
			await expect(highlights).toHaveCount(0);
			resolve();
			await expect(highlights).toBeVisible();
			await page.evaluate(() => window.scrollTo(200, 300));
			await expect.poll(() => page.evaluate(() => [scrollX, scrollY])).toEqual([200, 300]);
			const contentWidth = await page
				.getByRole('button', { name: 'Show content' })
				.evaluate((el) => {
					const content = document.createElement('div');
					content.textContent = 'Loaded content';
					content.style.cssText = 'position: fixed; top: 40px; left: 60px';
					el.replaceWith(content);
					return content.getBoundingClientRect().width;
				});
			await expect(highlights).toBeVisible();
			await expect(highlights).toHaveCSS('position', 'fixed');
			await expect(highlights).toHaveCSS('top', '30px');
			await expect(highlights).toHaveCSS('left', '50px');
			const highlightWidth = await highlights.evaluate((el) =>
				Number.parseFloat(getComputedStyle(el).width),
			);
			expect(highlightWidth).toBeCloseTo(contentWidth + 15);
		} finally {
			resolve();
		}
	});

	test('inspects a visible sibling appended after a hidden root', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/xray-client-only'));
		await expect(page.getByRole('button', { name: 'Show content' })).toBeVisible();
		const island = page.locator('astro-island');
		await island.evaluate((el) => {
			const input = document.createElement('input');
			input.type = 'hidden';
			el.replaceChildren(input);
		});
		const toolbar = page.locator('astro-dev-toolbar');
		await toolbar.getByRole('button', { name: 'Inspect', exact: true }).click();
		const highlight = toolbar.locator('astro-dev-toolbar-highlight');
		await expect(highlight).toHaveCSS('display', 'none');
		const width = await island.evaluate((el) => {
			const button = document.createElement('button');
			button.textContent = 'Loaded content';
			el.append(button);
			return button.getBoundingClientRect().width;
		});
		await expect(highlight).toBeVisible();
		expect(await highlight.evaluate((el) => Number.parseFloat(el.style.width))).toBeCloseTo(
			width + 15,
		);
		await highlight.focus();
		await expect(highlight.locator('astro-dev-toolbar-tooltip')).toBeVisible();
	});

	test('Inspect stops measuring on close and rescans when reopened', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/xray-client-only'));
		await expect(page.getByRole('button', { name: 'Show content' })).toBeVisible();
		const toolbar = page.locator('astro-dev-toolbar');
		const inspect = toolbar.getByRole('button', { name: 'Inspect', exact: true });
		await inspect.click();
		const highlight = toolbar.locator('astro-dev-toolbar-highlight');
		await expect(highlight).toBeVisible();
		await inspect.click();
		const reads = await page.locator('astro-island button').evaluate(async (el) => {
			let count = 0;
			const measure = el.getBoundingClientRect.bind(el);
			el.getBoundingClientRect = () => {
				count++;
				return measure();
			};
			el.style.width = '200px';
			await new Promise(requestAnimationFrame);
			await new Promise(requestAnimationFrame);
			return count;
		});
		expect(reads).toBe(0);
		await inspect.click();
		await expect(highlight).toHaveCSS('width', '215px');
	});

	test('keeps the focused tooltip for a fixed island in the viewport', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/xray-client-only'));
		await page.getByRole('button', { name: 'Show content' }).click();
		await page.getByText('Loaded content', { exact: true }).evaluate((element) => {
			element.style.top = 'auto';
			element.style.bottom = '20px';
			window.dispatchEvent(new Event('resize'));
		});
		const toolbar = page.locator('astro-dev-toolbar');
		await toolbar.getByRole('button', { name: 'Inspect', exact: true }).click();
		const highlight = toolbar.locator('astro-dev-toolbar-highlight');
		await highlight.focus();
		await expect(highlight.locator('astro-dev-toolbar-tooltip')).toBeInViewport({ ratio: 1 });
	});

	for (const tag of ['div', 'span']) {
		test(`inspects delayed content inside the same ${tag} island root`, async ({ page, astro }) => {
			await page.goto(astro.resolveUrl('/xray-client-only'));
			await expect(page.getByRole('button', { name: 'Show content' })).toBeVisible();
			const toolbar = page.locator('astro-dev-toolbar');
			await toolbar.getByRole('button', { name: 'Inspect', exact: true }).click();
			const island = page.locator('astro-island');
			await island.evaluate((el, name) => el.replaceChildren(document.createElement(name)), tag);
			const highlight = toolbar.locator('astro-dev-toolbar-highlight');
			await expect(highlight).toHaveCSS('display', 'none');
			await island.locator(tag).evaluate(async (el) => {
				await new Promise(requestAnimationFrame);
				await new Promise(requestAnimationFrame);
				el.textContent = 'Loaded content';
			});
			await expect(highlight).toBeVisible();
		});
	}

	test('inspects delayed content in a boxless wrapper', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/xray-client-only'));
		const button = page.getByRole('button', { name: 'Show content' });
		await expect(button).toBeVisible();
		const toolbar = page.locator('astro-dev-toolbar');
		await toolbar.getByRole('button', { name: 'Inspect', exact: true }).click();
		await button.evaluate((el) => {
			const wrapper = document.createElement('div');
			wrapper.style.display = 'contents';
			el.replaceWith(wrapper);
			el.setAttribute('hidden', '');
			wrapper.append(el);
		});
		const highlight = toolbar.locator('astro-dev-toolbar-highlight');
		await expect(highlight).toHaveCSS('display', 'none');
		const width = await page.locator('astro-island button').evaluate((el) => {
			el.removeAttribute('hidden');
			return el.getBoundingClientRect().width;
		});
		await expect(highlight).toBeVisible();
		const highlightWidth = await highlight.evaluate((el) =>
			Number.parseFloat(getComputedStyle(el).width),
		);
		expect(highlightWidth).toBeCloseTo(width + 15);
	});

	test('updates a boxless island highlight when its image loads', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/xray-client-only'));
		await expect(page.getByRole('button', { name: 'Show content' })).toBeVisible();
		const { promise, resolve } = Promise.withResolvers<void>();
		await page.route('**/delayed-image.svg', async (route) => {
			await promise;
			await route.fulfill({
				contentType: 'image/svg+xml',
				body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"></svg>',
			});
		});
		try {
			await page.locator('astro-island').evaluate((el) => {
				const wrapper = document.createElement('div');
				wrapper.style.display = 'contents';
				const image = new Image();
				image.src = '/delayed-image.svg';
				wrapper.append(image);
				el.replaceChildren(wrapper);
			});
			const toolbar = page.locator('astro-dev-toolbar');
			await toolbar.getByRole('button', { name: 'Inspect', exact: true }).click();
			const highlight = toolbar.locator('astro-dev-toolbar-highlight');
			await expect(highlight).toHaveCSS('display', 'none');
			resolve();
			await expect(highlight).toHaveCSS('width', '95px');
			await expect(highlight).toHaveCSS('height', '75px');
		} finally {
			resolve();
		}
	});

	test('inspects an empty island when it renders text without a wrapper', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/xray-client-only'));
		await expect(page.getByRole('button', { name: 'Show content' })).toBeVisible();
		const island = page.locator('astro-island');
		await island.evaluate((el) => el.replaceChildren());
		const toolbar = page.locator('astro-dev-toolbar');
		await toolbar.getByRole('button', { name: 'Inspect', exact: true }).click();
		const highlight = toolbar.locator('astro-dev-toolbar-highlight');
		await expect(highlight).toHaveCSS('display', 'none');
		const width = await island.evaluate((el) => {
			el.textContent = 'Loaded content';
			const range = document.createRange();
			range.selectNodeContents(el);
			return range.getBoundingClientRect().width;
		});
		await expect(highlight).toBeVisible();
		const highlightWidth = await highlight.evaluate((el) =>
			Number.parseFloat(getComputedStyle(el).width),
		);
		expect(highlightWidth).toBeCloseTo(width + 15);
	});

	test('dev toolbar exists in the page', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const devToolbar = page.locator('astro-dev-toolbar');
		await expect(devToolbar).toHaveCount(1);
	});

	test('mounts without errors when performance has no addEventListener', async ({
		page,
		astro,
	}) => {
		const errors: Error[] = [];
		page.on('pageerror', (error) => errors.push(error));
		// Playwright's fake clock replaces `performance` with an object lacking EventTarget methods.
		await page.clock.install();
		await page.goto(astro.resolveUrl('/'));

		const devToolbar = page.locator('astro-dev-toolbar');
		await expect(devToolbar).toHaveCount(1);
		expect(errors).toEqual([]);
	});

	test('shows app name on hover', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:home"]');
		const appButtonTooltip = appButton.locator('.item-tooltip');
		await appButton.hover();

		await expect(appButtonTooltip).toBeVisible();
	});

	test('can open Astro app', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:home"]');
		await appButton.click();

		const astroAppCanvas = toolbar.locator(
			'astro-dev-toolbar-app-canvas[data-app-id="astro:home"]',
		);
		const astroWindow = astroAppCanvas.locator('astro-dev-toolbar-window');
		await expect(astroWindow).toHaveCount(1);
		await expect(astroWindow).toBeVisible();

		// Toggle app off
		await appButton.click();
		await expect(astroWindow).not.toBeVisible();
	});

	test('show integration app', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/view-transition-a'));

		let toolbar = page.locator('astro-dev-toolbar');
		let appButton = toolbar.locator('button[data-app-id="astro:home"]');
		await appButton.click();

		let astroAppCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:home"]');
		let astroToolbarCards = await astroAppCanvas.locator('astro-dev-toolbar-card');
		await page.waitForSelector('astro-dev-toolbar-card');
		await expect(astroToolbarCards.first()).toBeVisible();

		let consolePromise = page.waitForEvent('console');
		await page.click('#go-to-b');
		await consolePromise;

		toolbar = page.locator('astro-dev-toolbar');
		appButton = toolbar.locator('button[data-app-id="astro:home"]');
		await appButton.click();

		astroAppCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:home"]');
		astroToolbarCards = await astroAppCanvas.locator('astro-dev-toolbar-card');
		await page.waitForSelector('astro-dev-toolbar-card');
		await expect(astroToolbarCards.first()).toBeVisible();
	});

	test('xray shows highlights and tooltips', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:xray"]');
		await appButton.click();

		const xrayCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:xray"]');
		const xrayHighlight = xrayCanvas.locator('astro-dev-toolbar-highlight');
		await expect(xrayHighlight).toBeVisible();

		await xrayHighlight.hover();
		const xrayHighlightTooltip = xrayHighlight.locator('astro-dev-toolbar-tooltip');
		await expect(xrayHighlightTooltip).toBeVisible();

		// Toggle app off
		await appButton.click();
		await expect(xrayHighlight).not.toBeVisible();
		await expect(xrayHighlightTooltip).not.toBeVisible();
	});

	test("xray tooltips don't overflow", async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/xray-overlay-positioning'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:xray"]');
		await appButton.click();

		const executeTest = async () => {
			const xrayCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:xray"]');
			const xrayHighlights = xrayCanvas.locator('astro-dev-toolbar-highlight');
			const xrayHighlightsCount = await xrayHighlights.count();

			for (let i = 0; i < xrayHighlightsCount; i++) {
				const currentHighlight = xrayHighlights.nth(i);
				await currentHighlight.hover();
				await expect(currentHighlight.locator('astro-dev-toolbar-tooltip')).toBeInViewport({
					ratio: 0.9,
				});
			}
		};

		// LTR
		await executeTest();

		// RTL
		await page.locator('body').evaluate((element) => ((element as HTMLElement).dir = 'rtl'));
		await executeTest();
	});

	test('xray escapes props content', async ({ page, astro }) => {
		let isAlertCalled = false;
		page.on('dialog', async (dialog) => {
			isAlertCalled = true;
			await dialog.accept();
		});

		await page.goto(astro.resolveUrl('/xray-props-escape'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:xray"]');
		await appButton.click();

		const xrayCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:xray"]');
		const xrayHighlight = xrayCanvas.locator('astro-dev-toolbar-highlight');
		await expect(xrayHighlight).toBeVisible();

		await xrayHighlight.hover();
		const xrayHighlightTooltip = xrayHighlight.locator('astro-dev-toolbar-tooltip');
		await expect(xrayHighlightTooltip).toBeVisible();

		const code = xrayHighlightTooltip.locator('pre > code');
		await expect(code).toHaveText(
			JSON.stringify({ name: `<img src='' onerror='alert(1)'>` }, undefined, 2),
		);
		expect(isAlertCalled).toBe(false);
	});

	test('xray shows no islands message when there are none', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/xray-no-islands'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:xray"]');
		await appButton.click();

		const xrayCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:xray"]');
		const auditHighlight = xrayCanvas.locator('astro-dev-toolbar-highlight');
		await expect(auditHighlight).not.toBeVisible();

		const xrayWindow = xrayCanvas.locator('astro-dev-toolbar-window');
		await expect(xrayWindow).toHaveCount(1);
		await expect(xrayWindow).toBeVisible();

		await expect(xrayWindow.locator('astro-dev-toolbar-icon[icon=lightbulb]')).toBeVisible();
	});

	test('audit shows highlights and tooltips', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');

		for (const auditHighlight of await auditHighlights.all()) {
			await expect(auditHighlight).toBeVisible();

			await auditHighlight.hover();
			const auditHighlightTooltip = auditHighlight.locator('astro-dev-toolbar-tooltip');
			await expect(auditHighlightTooltip).toBeVisible();
		}

		// Toggle app off
		await appButton.click();
	});

	test('audit shows no issues message when there are no issues', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/audit-no-warning'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlight = auditCanvas.locator('astro-dev-toolbar-highlight');
		await expect(auditHighlight).not.toBeVisible();

		const auditWindow = auditCanvas.locator('astro-dev-toolbar-audit-window');
		await expect(auditWindow).toHaveCount(1);
		await expect(auditWindow).toBeVisible();

		await expect(auditWindow.locator('.no-audit-container')).toBeVisible();
	});

	test('audit shows a window with list of problems', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditWindow = auditCanvas.locator('astro-dev-toolbar-audit-window');
		await expect(auditWindow).toHaveCount(1);
		await expect(auditWindow).toBeVisible();

		// Toggle app off
		await appButton.click();
		await expect(auditWindow).not.toBeVisible();
	});

	test('adjusts tooltip position if off-screen', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/tooltip-position'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');
		const highlights = (await auditHighlights.all()).filter((_, index) => index !== 1);
		for (const highlight of highlights) {
			await expect(highlight).toBeVisible();
			await highlight.hover();
			const tooltip = highlight.locator('astro-dev-toolbar-tooltip');
			await expect(tooltip).toBeVisible();
			const tooltipBox = (await tooltip.boundingBox())!;
			const { clientWidth, clientHeight } = await page.evaluate(() => ({
				clientWidth: document.documentElement.clientWidth,
				clientHeight: document.documentElement.clientHeight,
			}));
			expect(tooltipBox.x + tooltipBox.width).toBeLessThan(clientWidth);
			expect(tooltipBox.y + tooltipBox.height).toBeLessThan(clientHeight);
		}
	});

	test('tooltip is rendered behind audit list window', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/tooltip-position'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:audit"]');
		await appButton.click();

		const auditCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="astro:audit"]');
		const auditHighlights = auditCanvas.locator('astro-dev-toolbar-highlight');
		const auditWindow = auditCanvas.locator('astro-dev-toolbar-audit-window');
		await expect(auditWindow).toBeVisible();
		await expect(auditHighlights).toHaveCount(4);
		const highlight = auditHighlights.nth(1);
		await expect(highlight).toBeVisible();
		await highlight.focus();
		const tooltip = highlight.locator('astro-dev-toolbar-tooltip');
		await expect(tooltip).toBeVisible();
		const box = (await tooltip.boundingBox())!;
		const windowOnTop = await auditWindow.evaluate((element, tooltipBox) => {
			const panel = element.getBoundingClientRect();
			const left = Math.max(panel.left, tooltipBox.x);
			const right = Math.min(panel.right, tooltipBox.x + tooltipBox.width);
			const top = Math.max(panel.top, tooltipBox.y);
			const bottom = Math.min(panel.bottom, tooltipBox.y + tooltipBox.height);
			const root = element.getRootNode() as ShadowRoot;
			return (
				left < right &&
				top < bottom &&
				root.elementFromPoint((left + right) / 2, (top + bottom) / 2) === element
			);
		}, box);
		expect(windowOnTop).toBe(true);
	});

	test('can open Settings app', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="astro:settings"]');
		await appButton.click();

		const settingsAppCanvas = toolbar.locator(
			'astro-dev-toolbar-app-canvas[data-app-id="astro:settings"]',
		);
		const settingsWindow = settingsAppCanvas.locator('astro-dev-toolbar-window');
		await expect(settingsWindow).toHaveCount(1);
		await expect(settingsWindow).toBeVisible();

		// Toggle app off
		await appButton.click();
		await expect(settingsWindow).not.toBeVisible();
	});

	test('Opening an app closes the currently opened app', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');
		let appButton = toolbar.locator('button[data-app-id="astro:settings"]');
		await appButton.click();

		const settingsAppCanvas = toolbar.locator(
			'astro-dev-toolbar-app-canvas[data-app-id="astro:settings"]',
		);
		const settingsWindow = settingsAppCanvas.locator('astro-dev-toolbar-window');
		await expect(settingsWindow).toHaveCount(1);
		await expect(settingsWindow).toBeVisible();

		// Click the astro app
		appButton = toolbar.locator('button[data-app-id="astro:home"]');
		await appButton.click();

		const astroAppCanvas = toolbar.locator(
			'astro-dev-toolbar-app-canvas[data-app-id="astro:home"]',
		);
		const astroWindow = astroAppCanvas.locator('astro-dev-toolbar-window');
		await expect(astroWindow).toHaveCount(1);
		await expect(astroWindow).toBeVisible();

		await expect(settingsWindow).not.toBeVisible();
	});

	test('Settings app contains message on disabling the toolbar', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');
		let appButton = toolbar.locator('button[data-app-id="astro:settings"]');
		await appButton.click();

		const settingsAppCanvas = toolbar.locator(
			'astro-dev-toolbar-app-canvas[data-app-id="astro:settings"]',
		);
		const settingsWindow = settingsAppCanvas.locator('astro-dev-toolbar-window');
		await expect(settingsWindow).toHaveCount(1);
		await expect(settingsWindow).toBeVisible();

		const hideToolbar = settingsWindow.getByRole('heading', { name: 'Hide toolbar' });
		await expect(hideToolbar).toBeVisible();
	});

	test('supports third-party apps', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="my-plugin"]');
		await appButton.click();

		const myAppCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="my-plugin"]');
		const myAppWindow = myAppCanvas.locator('astro-dev-toolbar-window');
		await expect(myAppWindow).toHaveCount(1);
		await expect(myAppWindow).toBeVisible();

		await expect(myAppWindow).toContainText('Hello from the server!');

		// Toggle app off
		await appButton.click();
		await expect(myAppWindow).not.toBeVisible();
	});

	test('third-party app content survives a client-side navigation', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/view-transition-a'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="my-plugin"]');
		await appButton.click();

		const myAppCanvas = toolbar.locator('astro-dev-toolbar-app-canvas[data-app-id="my-plugin"]');
		const myAppWindow = myAppCanvas.locator('astro-dev-toolbar-window');
		await expect(myAppWindow).toHaveCount(1);

		await page.click('#go-to-b');

		// Wait for content that only exists on the second page, so the swap has
		// definitely finished before the canvas is inspected.
		await expect(page.locator('#go-to-a')).toBeVisible();

		// Navigating re-appends the toolbar into the swapped body, which reconnects
		// every app canvas. The app rendered its content once in `init()` and is
		// never initialized again, so the canvas must not discard it.
		await expect(myAppWindow).toHaveCount(1);
		await expect(myAppWindow).toBeVisible();
	});

	test('islands include their server and client render time', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const island = page.locator('astro-island');
		await expect(island).toHaveCount(1);

		await expect(island).toHaveAttribute('server-render-time', /\d/);
		await expect(island).toHaveAttribute('client-render-time', /\d/);
	});

	test('apps can show notifications', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');
		const appButton = toolbar.locator('button[data-app-id="my-plugin"]');
		await appButton.click();

		const customAppNotification = appButton.locator('.icon .notification');
		await expect(customAppNotification).toHaveAttribute('data-active');
		await expect(customAppNotification).toHaveAttribute('data-level', 'warning');

		await expect(customAppNotification).toBeVisible();
	});

	test('can quit apps by clicking outside the window', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');
		for (const appId of ['astro:home', 'astro:audit', 'astro:xray', 'astro:settings']) {
			const appButton = toolbar.locator(`button[data-app-id="${appId}"]`);
			await appButton.click();

			await expect(appButton).toHaveClass('item active');
			await page.click('body');
			await expect(appButton).not.toHaveClass('active');
		}
	});

	test('can adjust the placement', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/audit-no-warning'));

		const toolbar = page.locator('astro-dev-toolbar');
		const settingsAppButton = toolbar.locator('button[data-app-id="astro:settings"]');
		await settingsAppButton.click();

		const settingsAppCanvas = toolbar.locator(
			'astro-dev-toolbar-app-canvas[data-app-id="astro:settings"]',
		);
		const settingsWindow = settingsAppCanvas.locator('astro-dev-toolbar-window');
		await expect(settingsWindow).toBeVisible();

		for (const placement of ['bottom-left', 'bottom-center', 'bottom-right']) {
			const select = toolbar.getByRole('combobox');
			await expect(select).toBeVisible();
			await select.selectOption(placement);

			const toolbarRoot = toolbar.locator('#dev-toolbar-root');
			await expect(toolbarRoot).toHaveAttribute('data-placement', placement);

			for (const appId of ['astro:home', 'astro:xray', 'astro:settings']) {
				const appButton = toolbar.locator(`button[data-app-id="${appId}"]`);
				await appButton.click();

				const appCanvas = toolbar.locator(`astro-dev-toolbar-app-canvas[data-app-id="${appId}"]`);
				const appWindow = appCanvas.locator('astro-dev-toolbar-window');
				await expect(appWindow).toBeVisible();
				await expect(appWindow).toHaveJSProperty('placement', placement);
			}
		}
	});

	test('hidden on print media', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/'));

		const toolbar = page.locator('astro-dev-toolbar');

		const settingsAppButton = toolbar.locator('button[data-app-id="astro:settings"]');
		await settingsAppButton.click();

		const settingsAppCanvas = toolbar.locator(
			'astro-dev-toolbar-app-canvas[data-app-id="astro:settings"]',
		);
		const settingsWindow = settingsAppCanvas.locator('astro-dev-toolbar-window');
		await expect(settingsWindow).toBeVisible();

		await page.emulateMedia({ media: 'print' });
		await expect(settingsWindow).not.toBeVisible();

		await page.emulateMedia({ media: 'screen' });
		await expect(settingsWindow).toBeVisible();

		await settingsAppButton.click();
		await expect(settingsWindow).not.toBeVisible();
	});
});
