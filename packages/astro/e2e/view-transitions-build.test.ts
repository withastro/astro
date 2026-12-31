import { type Page, expect } from '@playwright/test';
import { type PreviewServer, loadFixture, testFactory } from './test-utils.ts';

const root = './fixtures/view-transitions-build/';
const test = testFactory(import.meta.url, { root });

let previewServer: PreviewServer;

test.afterAll(async () => {
	await previewServer.stop();
});

function collect(page: Page) {
	const lines: string[] = [];
	const scripts: string[] = [];
	page.on('console', (msg) => {
		const txt = msg.text();
		txt.startsWith('[test] ') && lines.push(txt.substring(7));
	});
	page.on('request', (request) => {
		request.resourceType() === 'script' && scripts.push(request.url());
	});
	return { lines, scripts };
}

async function navigateAndExpectOrder(page: Page, lines: string[]) {
	await page.click('#click-inline-module');
	await expect.poll(() => lines.length).toBe(2);
	expect(lines.join(', '), 'should raise page-load after inline module').toBe(
		'inline module, page-load',
	);
}

test.describe('View Transitions with the router in an external script', () => {
	test.beforeAll(async ({ astro }) => {
		await astro.build();
		previewServer = await astro.preview();
	});

	test('page-load event waits for inlined module scripts when the new page preloads the router', async ({
		page,
		astro,
	}) => {
		const { lines, scripts } = collect(page);
		await page.goto(astro.resolveUrl('/'), { waitUntil: 'networkidle' });
		await page.evaluate((url) => {
			document.addEventListener('astro:before-swap', (e) => {
				const link = e.newDocument.createElement('link');
				link.rel = 'modulepreload';
				link.href = url;
				e.newDocument.head.prepend(link);
			});
		}, scripts[0]);
		await navigateAndExpectOrder(page, lines);
	});

	test('the router is not loaded again when its URL contains a character reference', async ({
		page,
		astro,
	}) => {
		// Parsed as HTML, `&copy` is a different character, even without a semicolon.
		await page.route(astro.resolveUrl('/'), async (route) => {
			const response = await route.fetch();
			const body = (await response.text()).replace(/(src="[^"]+\.js)"/, '$1?v=1&amp;copy"');
			await route.fulfill({ response, body });
		});
		const { lines, scripts } = collect(page);
		await page.goto(astro.resolveUrl('/'), { waitUntil: 'networkidle' });
		expect(scripts).toHaveLength(1);
		expect(scripts[0]).toMatch(/\?v=1&copy$/);
		// The new page loads the router from its usual URL. Keep it out, so that only the wait script is left.
		await page.evaluate(() => {
			document.addEventListener('astro:before-swap', (e) => {
				e.newDocument.querySelector('script[src]')?.remove();
			});
		});
		await navigateAndExpectOrder(page, lines);
		expect(scripts, 'should request no other script').toHaveLength(1);
	});
});

test.describe('View Transitions with the router inlined into the page', () => {
	test.beforeAll(async () => {
		await previewServer?.stop();
		const astro = await loadFixture(import.meta.url, {
			root,
			// A second build into the same directory would import the first build's cached modules.
			outDir: './dist/inlined/',
			vite: { build: { assetsInlineLimit: 1_000_000 } },
		});
		await astro.build();
		previewServer = await astro.preview();
	});

	test('the page is not requested as a script', async ({ page, astro }) => {
		// The page removes its query string before the router runs.
		await page.route('**/?query', async (route) => {
			const response = await route.fetch();
			const body = (await response.text()).replace(
				'</body>',
				'<script>history.replaceState(history.state, "", "/")</script></body>',
			);
			await route.fulfill({ response, body });
		});
		const { lines, scripts } = collect(page);
		await page.goto(astro.resolveUrl('/?query'), { waitUntil: 'networkidle' });
		await navigateAndExpectOrder(page, lines);
		expect(scripts.filter((url) => !url.startsWith('data:'))).toEqual([]);
	});
});
