import { expect } from '@playwright/test';
import { type DevServer, scrollToElement, testFactory, waitForHydrate } from './test-utils.ts';

const test = testFactory(import.meta.url, { root: './fixtures/solid-component/' });

let devServer: DevServer;

test.beforeAll(async ({ astro }) => {
	devServer = await astro.startDevServer();
});

test.afterAll(async () => {
	await devServer.stop();
});

test.describe('Solid islands that start after another island', () => {
	test('client:visible island hydrates its SSR DOM after client:load and client:only islands', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/late-islands/'));

		const first = page.locator('#first');
		await waitForHydrate(page, first);
		await first.locator('.increment').click();
		await expect(first.locator('pre')).toHaveText('1');

		await expect(page.locator('#client-only-slot'), 'client:only island rendered').toHaveText(
			'Named slot content',
		);

		const late = page.locator('#late');
		// Hydration reuses this node; a client render would replace it.
		await late.evaluate((node) => {
			(node as any).__ssrNode = true;
		});
		await scrollToElement(late);
		await waitForHydrate(page, late);

		await expect(late, 'SSR DOM is reused').toHaveJSProperty('__ssrNode', true);
		await expect(page.locator('#late'), 'island is not rendered twice').toHaveCount(1);
		await late.locator('.increment').click();
		await expect(late.locator('pre')).toHaveText('1');
	});

	test('client:only islands mount when no island hydrates', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/client-only-islands/'));

		for (const id of ['#client-only-a', '#client-only-b']) {
			const island = page.locator(id);
			await waitForHydrate(page, island);
			await expect(island).toHaveText('Framework client:only component');
		}
	});
});
