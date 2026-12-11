import { expect } from '@playwright/test';
import { testFactory } from './test-utils.ts';

const test = testFactory(import.meta.url, {
	root: '../test/fixtures/css-order-layout/',
	devToolbar: { enabled: false },
});

test('keyboard navigation preserves the layout button style and restores focus', async ({
	page,
	astro,
}) => {
	const server = await astro.startDevServer();
	try {
		await page.goto(astro.resolveUrl('/'));
		const button = page.getByRole('button', { name: 'Navigation' });
		await page.keyboard.press('Tab');
		await expect(button).toBeFocused();
		await expect(button).toHaveCSS('color', 'rgb(0, 0, 255)');
		await expect(button).toHaveCSS('outline-style', 'solid');
		await page.keyboard.press('Enter');
		await page.keyboard.press('Tab');
		await expect(page.getByRole('link', { name: 'Subpage' })).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('navigation')).toBeHidden();
		await expect(button).toBeFocused();
	} finally {
		await server.stop();
	}
});
