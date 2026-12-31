import { type Page, expect } from '@playwright/test';
import { type DevServer, testFactory, waitForHydrate, warmupDevServer } from './test-utils.ts';

declare global {
	interface Window {
		preloads: string[];
		restoredScrollY?: number;
		initialScrollRestoration?: ScrollRestoration;
		clientSideRouterForTestsParkedHere?: (
			url: string,
			options?: {
				history?: 'auto' | 'replace' | 'push';
				formData?: FormData;
				sourceElement?: Element;
			},
		) => void;
	}
}

const test = testFactory(import.meta.url, { root: './fixtures/view-transitions/' });

let devServer: DevServer;

test.beforeAll(async ({ astro, browser }) => {
	devServer = await astro.startDevServer();
	await warmupDevServer(browser, astro.resolveUrl('/one'));
});

test.afterAll(async () => {
	await devServer.stop();
});

function collectLoads(page: Page) {
	const loads: string[] = [];
	// Push synchronously; an async handler awaiting `page.title()` races with assertions (often on Firefox).
	page.on('load', () => {
		const url = page.url();
		if (url !== 'about:blank') loads.push(url);
	});
	const expectLoads = async (count: number) => {
		await expect
			.poll(() => loads.length, { timeout: 10_000, message: `Expected ${count} loads` })
			.toBe(count);
	};
	return expectLoads;
}
function scrollToBottom(page: Page) {
	return page.evaluate(() => {
		window.scrollY = document.documentElement.scrollHeight;
		window.dispatchEvent(new Event('scroll'));
	});
}

function collectPreloads(page: Page) {
	return page.evaluate(() => {
		window.preloads = [];
		const observer = new MutationObserver((mutations) => {
			mutations.forEach((mutation) =>
				mutation.addedNodes.forEach((node) => {
					const link = node as HTMLLinkElement;
					if (link.nodeName === 'LINK' && link.rel === 'preload') window.preloads.push(link.href);
				}),
			);
		});
		observer.observe(document.head, { childList: true });
	});
}

async function nativeViewTransition(page: Page) {
	return page.evaluate(() => document.startViewTransition !== undefined);
}

test.describe('View Transitions', () => {
	test('Moving from page 1 to page 2', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// go to page 2
		await page.click('#click-two');
		p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');

		await expectLoads(1);
	});

	test('Back button is captured', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// go to page 2
		await page.click('#click-two');
		p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');

		// Back to page 1
		await page.goBack();
		p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		await expectLoads(1);
	});

	test('Clicking on a link with nested content', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);
		// Go to page 4
		await page.goto(astro.resolveUrl('/four'));
		let p = page.locator('#four');
		await expect(p, 'should have content').toHaveText('Page 4');

		// Go to page 1
		await page.click('#click-one');
		p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		await expectLoads(1);
	});

	test('Clicking on a link to a page with non-recommended headers', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);
		// Go to page 4
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// Go to page 1
		await page.click('#click-seven');
		p = page.locator('#seven');
		await expect(p, 'should have content').toHaveText('Page 7');

		await expectLoads(1);
	});

	test('Moving to a page without ClientRouter triggers a full page navigation', async ({
		page,
		astro,
	}) => {
		const expectLoads = collectLoads(page);

		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
		await expectLoads(1);

		// Go to page 3 which does *not* have ClientRouter enabled
		await page.click('#click-three');
		p = page.locator('#three');
		await expect(p, 'should have content').toHaveText('Page 3');
		await expectLoads(2);
	});

	test('Moving within a page without ClientRouter does not trigger a full page navigation', async ({
		page,
		astro,
	}) => {
		const expectLoads = collectLoads(page);
		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
		await expectLoads(1);

		// Go to page 3 which does *not* have ClientRouter enabled
		await page.click('#click-three');
		p = page.locator('#three');
		await expect(p, 'should have content').toHaveText('Page 3');
		await expectLoads(2);

		// click a hash link to navigate further down the page
		await page.click('#click-hash');
		// still on page 3
		p = page.locator('#three');
		await expect(p, 'should have content').toHaveText('Page 3');
		// There should no additional loads for the hash change
		await expectLoads(2);

		// check that we are further down the page
		const Y = await page.evaluate(() => window.scrollY);
		expect(Y, 'The target is further down the page').toBeGreaterThan(0);
		// There should no additional loads for the hash change
		await expectLoads(2);
	});

	test('Moving from a page without ClientRouter w/ back button', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);
		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
		await expectLoads(1);

		// Go to page 3 which does *not* have ClientRouter enabled
		await page.click('#click-three');
		p = page.locator('#three');
		await expect(p, 'should have content').toHaveText('Page 3');
		await expectLoads(2);

		// Back to page 1
		await page.goBack();
		p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
		await expectLoads(3);
	});

	test('Declarative Shadow DOM elements are attached after transitions', async ({
		page,
		astro,
	}) => {
		const expectLoads = collectLoads(page);

		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));

		// transition to DSD page
		await page.click('#click-declarative-shadow-dom');
		const host = page.locator('#dsd-host');
		await expect(host, 'should have content').toHaveText('Welcome to the Shadow Realm!');
		await expectLoads(1);
	});

	test('Stylesheets in the head are waited on', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		await collectPreloads(page);

		// Go to page 2
		await page.click('#click-two');
		p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');
		await expect(p, 'imported CSS updated').toHaveCSS('font-size', '24px');
		const preloads = await page.evaluate(() => window.preloads);
		expect(preloads.length === 1 && preloads[0].endsWith('/two.css')).toBeTruthy();
	});

	test('astro:page-load event fires when navigating to new page', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		const p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// go to page 2
		await page.click('#click-two');
		const article = page.locator('#twoarticle');
		await expect(article, 'should have script content').toHaveText('works');
	});

	test('astro:page-load event fires when navigating directly to a page', async ({
		page,
		astro,
	}) => {
		// Go to page 2
		await page.goto(astro.resolveUrl('/two'));
		const article = page.locator('#twoarticle');
		await expect(article, 'should have script content').toHaveText('works');
	});

	test('astro:after-swap event fires right after the swap', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// go to page 2
		await page.click('#click-two');
		p = page.locator('#two');
		const h = page.locator('html');
		await expect(h, 'imported CSS updated').toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	});

	test('No page rendering during swap()', async ({ page, astro }) => {
		// This has been a problem with theme switchers (e.g. for darkmode)
		// Swap() should not trigger any page renders and give users the chance to
		// correct attributes in the astro:after-swap handler before they become visible

		// This test uses a CSS animation to detect page rendering
		// The test succeeds if no additional animation beside those of the
		// view transition is triggered during swap()

		// Only works for browsers with native view transitions
		if (!(await nativeViewTransition(page))) return;

		await page.goto(astro.resolveUrl('/listener-one'));
		let p = page.locator('#totwo');
		await expect(p, 'should have content').toHaveText('Go to listener two');

		// setting the blue class on the html element triggers a CSS animation
		let animations = await page.evaluate(async () => {
			document.documentElement.classList.add('blue');
			return document.getAnimations();
		});
		expect(animations.length).toEqual(1);

		// go to page 2
		await page.click('#totwo');
		p = page.locator('#toone');
		await expect(p, 'should have content').toHaveText('Go to listener one');
		// swap() resets the "blue" class, as it is not set in the static html of page 2
		// The astro:after-swap listener (defined in the layout) sets it to "blue" again.
		// The temporarily missing class must not trigger page rendering.

		// When the after-swap listener starts, no animations should be running
		// after-swap listener sets animations to document.getAnimations().length
		// and we expect this to be zero
		await expect(page.locator('html')).toHaveAttribute('animations', '0');
	});

	test('click hash links does not do navigation', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		const p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// Clicking 1 stays put
		await page.click('#click-one');
		await expect(p, 'should have content').toHaveText('Page 1');
	});

	test('click self link (w/o hash) does not do navigation', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		const p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// Clicking href="" stays on page
		await page.click('#click-self');
		await expect(p, 'should have content').toHaveText('Page 1');
		await expectLoads(1);
	});

	test('Scroll position restored on back button', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/long-page'));
		let article = page.locator('#longpage');
		await expect(article, 'should have script content').toBeVisible();

		await scrollToBottom(page);
		const oldScrollY = await page.evaluate(() => window.scrollY);

		// go to page long-page
		await page.click('#click-one');
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// Back to page 1
		await page.goBack();

		const newScrollY = await page.evaluate(() => window.scrollY);
		expect(oldScrollY).toEqual(newScrollY);
	});

	test('Scroll position restored instantly with smooth scroll-behavior', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/smooth-scroll'));
		await expect(page.locator('#smooth-scroll')).toBeVisible();

		await page.evaluate(() => window.scrollTo({ top: 2000, behavior: 'instant' }));
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(2000);

		await page.click('#click-one');
		await expect(page.locator('#one'), 'should have content').toHaveText('Page 1');

		// Read scrollY synchronously after the router restores it, before a smooth scroll could progress
		await page.evaluate(() =>
			document.addEventListener(
				'astro:after-swap',
				() => (window.restoredScrollY = window.scrollY),
				{ once: true },
			),
		);
		await page.goBack();
		await expect.poll(() => page.evaluate(() => window.restoredScrollY)).toBe(2000);
	});

	test('Reload leaves scroll restoration to the browser', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/long-page'));
		await expect(page.locator('#longpage')).toBeInViewport();

		await page.evaluate(() => window.scrollTo({ top: 1000, behavior: 'instant' }));
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1000);
		expect(await page.evaluate(() => history.scrollRestoration)).toBe('manual');

		// Capture the mode the browser sees at document start, before the router's module runs
		await page.addInitScript(() => {
			window.initialScrollRestoration = history.scrollRestoration;
		});
		await page.reload();
		await expect(page.locator('#longpage')).toBeAttached();

		expect(await page.evaluate(() => window.initialScrollRestoration)).toBe('auto');
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1000);
		expect(await page.evaluate(() => history.scrollRestoration)).toBe('manual');
	});

	test('History navigation after a cancelled unload restores manual scroll restoration', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/long-page'));
		await expect(page.locator('#longpage')).toBeInViewport();
		await page.click('#click-one');
		await expect(page.locator('#one')).toBeVisible();

		// Simulate a `beforeunload` that doesn't end in an unload (e.g. a cancelled prompt)
		await page.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
		expect(await page.evaluate(() => history.scrollRestoration)).toBe('auto');

		await page.goBack();
		await expect(page.locator('#longpage')).toBeVisible();
		await page.goForward();
		await expect(page.locator('#one')).toBeVisible();
		expect(await page.evaluate(() => history.scrollRestoration)).toBe('manual');
	});

	test('Scroll driven by requestAnimationFrame does not write history and is restored', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/one'));
		await expect(page.locator('#one')).toBeVisible();
		await page.click('#click-longpage');
		await expect(page.locator('#longpage')).toBeVisible();

		const historyWrites = await page.evaluate(async () => {
			let writes = 0;
			const { pushState, replaceState } = history;
			history.pushState = (...args) => (writes++, pushState.apply(history, args));
			history.replaceState = (...args) => (writes++, replaceState.apply(history, args));
			for (let frame = 1; frame <= 20; frame++) {
				await new Promise(requestAnimationFrame);
				scrollTo({ top: frame * 50, behavior: 'instant' });
			}
			await new Promise((resolve) => setTimeout(resolve, 200));
			history.pushState = pushState;
			history.replaceState = replaceState;
			return writes;
		});
		expect(historyWrites).toBe(0);
		expect(await page.evaluate(() => window.scrollY)).toBe(1000);

		await page.goBack();
		await expect(page.locator('#one')).toBeVisible();
		await page.goForward();
		await expect(page.locator('#longpage')).toBeVisible();
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1000);
	});

	test('Scroll position restored on back button across a full page load', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/one'));
		await page.click('#click-longpage');
		await expect(page.locator('#longpage')).toBeVisible();
		await page.evaluate(() => scrollTo({ top: 1000, behavior: 'instant' }));

		// A full page load starts a new history index sequence
		await page.goto(astro.resolveUrl('/one'));
		await page.click('#click-longpage');
		await expect(page.locator('#longpage')).toBeVisible();
		await page.evaluate(() => scrollTo({ top: 300, behavior: 'instant' }));

		await page.goBack();
		await expect(page.locator('#one')).toBeVisible();
		await page.goBack();
		await expect(page.locator('#longpage')).toBeVisible();
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1000);

		await page.goForward();
		await expect(page.locator('#one')).toBeVisible();
		await page.goForward();
		await expect(page.locator('#longpage')).toBeVisible();
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300);
	});

	test('Scroll position recorded during a traversal survives a reload', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/long-page'));
		await expect(page.locator('#longpage')).toBeVisible();
		await page.evaluate(() => document.querySelector<HTMLElement>('#click-one')!.click());
		await expect(page.locator('#one')).toBeVisible();
		await page.goBack();
		await expect(page.locator('#longpage')).toBeVisible();
		await page.evaluate(() => scrollTo({ top: 1000, behavior: 'instant' }));
		await page.goForward();
		await expect(page.locator('#one')).toBeVisible();

		await page.reload();
		await expect(page.locator('#one')).toBeVisible();
		await page.goBack();
		await expect(page.locator('#longpage')).toBeVisible();
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1000);
	});

	for (const [name, navigate] of [
		[
			'location.hash',
			() => {
				location.hash = '#click-one-again';
			},
		],
		['a third-party pushState()', () => history.pushState(null, '', '?q=1')],
	] as const) {
		test(`Scroll position restored on back button after ${name}`, async ({ page, astro }) => {
			await page.goto(astro.resolveUrl('/long-page'));
			await expect(page.locator('#longpage')).toBeVisible();
			test.skip(
				name !== 'location.hash' && !(await page.evaluate(() => 'navigation' in window)),
				'Without the Navigation API, the router cannot see a pushState() by another script',
			);
			await page.evaluate(() => scrollTo({ top: 1000, behavior: 'instant' }));
			await page.evaluate(navigate);
			await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));

			await page.goBack();
			await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1000);
		});
	}

	test('Scroll position restored on back button after location.hash without the Navigation API', async ({
		page,
		astro,
	}) => {
		await page.addInitScript(() => {
			// Simulate a browser without the Navigation API
			// @ts-expect-error -- `navigation` is not optional in the DOM types
			delete window.navigation;
		});
		await page.goto(astro.resolveUrl('/long-page'));
		await expect(page.locator('#longpage')).toBeVisible();
		expect(await page.evaluate(() => 'navigation' in window)).toBe(false);
		await page.evaluate(() => scrollTo({ top: 1000, behavior: 'instant' }));
		// Let the `scroll` event reach the router
		await page.evaluate(() => new Promise(requestAnimationFrame));
		await page.evaluate(() => {
			location.hash = '#click-one-again';
		});

		await page.goBack();
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1000);
	});

	test('Scroll position restored on back button after a third-party pushState() without the Navigation API', async ({
		page,
		astro,
	}) => {
		await page.addInitScript(() => {
			// Simulate a browser without the Navigation API
			// @ts-expect-error -- `navigation` is not optional in the DOM types
			delete window.navigation;
		});
		await page.goto(astro.resolveUrl('/long-page'));
		await expect(page.locator('#longpage')).toBeVisible();
		expect(await page.evaluate(() => 'navigation' in window)).toBe(false);
		await page.evaluate(() => scrollTo({ top: 1000, behavior: 'instant' }));
		// Let the `scroll` event reach the router
		await page.evaluate(() => new Promise(requestAnimationFrame));
		await page.evaluate(() => {
			history.pushState(null, '', '#click-one-again');
			scrollTo({ top: 2000, behavior: 'instant' });
		});
		await page.evaluate(() => new Promise(requestAnimationFrame));

		await page.goBack();
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1000);
	});

	test('Scroll position restored after a third-party pushState() and a router navigation without the Navigation API', async ({
		page,
		astro,
	}) => {
		await page.addInitScript(() => {
			// Simulate a browser without the Navigation API
			// @ts-expect-error -- `navigation` is not optional in the DOM types
			delete window.navigation;
		});
		await page.goto(astro.resolveUrl('/long-page'));
		await expect(page.locator('#longpage')).toBeVisible();
		await page.evaluate(() => scrollTo({ top: 1000, behavior: 'instant' }));
		await page.evaluate(() => new Promise(requestAnimationFrame));
		// No scroll after the pushState(), so only the router navigation can record the position
		await page.evaluate(() => history.pushState(null, '', '?q=1'));
		await page.evaluate(() => new Promise(requestAnimationFrame));
		await page.click('#click-one-again');
		await expect(page.locator('#one')).toBeVisible();
		await page.goBack();
		await page.goBack();
		await expect(page.locator('#longpage')).toBeVisible();
		await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1000);
	});

	test('Fragment scroll position restored on back button', async ({ page, astro }) => {
		// Go to the long page
		await page.goto(astro.resolveUrl('/long-page'));
		let locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();

		// Scroll down to middle fragment
		await page.click('#click-scroll-down');
		locator = page.locator('#click-one-again');
		await expect(locator).toBeInViewport();

		// Scroll up to top fragment
		await page.click('#click-scroll-up');
		locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();

		// Back to middle of the page
		await page.goBack();
		locator = page.locator('#click-one-again');
		await expect(locator).toBeInViewport();
	});

	test('Scroll position restored when transitioning back to fragment', async ({ page, astro }) => {
		// Go to the long page
		await page.goto(astro.resolveUrl('/long-page'));
		let locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();

		// Scroll down to middle fragment
		await page.click('#click-scroll-down');
		locator = page.locator('#click-one-again');
		await expect(locator).toBeInViewport();

		// goto page 1
		await page.click('#click-one-again');
		locator = page.locator('#one');
		await expect(locator).toHaveText('Page 1');

		// Back to middle of the previous page
		await page.goBack();
		locator = page.locator('#click-one-again');
		await expect(locator).toBeInViewport();
	});

	test('Scroll position restored on forward button', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// go to page long-page
		await page.click('#click-longpage');
		let article = page.locator('#longpage');
		await expect(article, 'should have script content').toBeVisible();

		await scrollToBottom(page);
		const oldScrollY = await page.evaluate(() => window.scrollY);

		// Back to page 1
		await page.goBack();

		// Go forward
		await page.goForward();
		article = page.locator('#longpage');
		await expect(article, 'should have script content').toBeVisible();

		const newScrollY = await page.evaluate(() => window.scrollY);
		expect(oldScrollY).toEqual(newScrollY);
	});

	test('Fragment scroll position restored on forward button', async ({ page, astro }) => {
		// Go to the long page
		await page.goto(astro.resolveUrl('/long-page'));
		let locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();

		// Scroll down to middle fragment
		await page.click('#click-scroll-down');
		locator = page.locator('#click-one-again');
		await expect(locator).toBeInViewport();

		// Scroll back to top
		await page.goBack();
		locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();

		// Forward to middle of page
		await page.goForward();
		locator = page.locator('#click-one-again');
		await expect(locator).toBeInViewport();
	});

	test('View Transitions Rule', async ({ page, astro }) => {
		let consoleCount = 0;
		page.on('console', (msg) => {
			// This count is used for transition events
			if (msg.text() === 'ready') consoleCount++;
		});
		// Don't test back and forward '' to '', because They are not stored in the history.
		// click '' to '' (transition)
		await page.goto(astro.resolveUrl('/long-page'));
		let locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();
		let consolePromise = page.waitForEvent('console');
		await page.click('#click-self');
		await consolePromise;
		locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();
		expect(consoleCount).toEqual(1);

		// click '' to 'hash' (no transition)
		await page.click('#click-scroll-down');
		locator = page.locator('#click-one-again');
		await expect(locator).toBeInViewport();
		expect(consoleCount).toEqual(1);

		// back 'hash' to '' (no transition)
		await page.goBack();
		locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();
		expect(consoleCount).toEqual(1);

		// forward '' to 'hash' (no transition)
		// NOTE: the networkidle below is needed for Firefox to consistently
		// pass the `#longpage` viewport check below
		await page.goForward({ waitUntil: 'networkidle' });
		locator = page.locator('#click-one-again');
		await expect(locator).toBeInViewport();
		expect(consoleCount).toEqual(1);

		// click 'hash' to 'hash' (no transition)
		await page.click('#click-scroll-up');
		locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();
		expect(consoleCount).toEqual(1);

		// back 'hash' to 'hash' (no transition)
		await page.goBack();
		locator = page.locator('#click-one-again');
		await expect(locator).toBeInViewport();
		expect(consoleCount).toEqual(1);

		// forward 'hash' to 'hash' (no transition)
		await page.goForward();
		locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();
		expect(consoleCount).toEqual(1);

		// click 'hash' to '' (transition)
		consolePromise = page.waitForEvent('console');
		await page.click('#click-self');
		await consolePromise;
		locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();
		expect(consoleCount).toEqual(2);

		// back '' to 'hash' (transition)
		consolePromise = page.waitForEvent('console');
		await page.goBack();
		await consolePromise;
		locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();
		expect(consoleCount).toEqual(3);

		// forward 'hash' to '' (transition)
		consolePromise = page.waitForEvent('console');
		await page.goForward();
		await consolePromise;
		locator = page.locator('#longpage');
		await expect(locator).toBeInViewport();
		expect(consoleCount).toEqual(4);
	});

	test('<Image /> component forwards transitions to the <img>', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/image-one'));
		const img = page.locator('img[data-astro-transition-scope]');
		await expect(img).toBeVisible();
	});

	test('<video> can persist using transition:persist', async ({ page, astro }) => {
		const getTime = () => document.querySelector('video')!.currentTime;

		// Go to page 1
		await page.goto(astro.resolveUrl('/video-one'));
		const vid = page.locator('video');
		await expect(vid).toBeVisible();
		// Mute the video before playing; otherwise, there's actually sounds when testing
		await vid.evaluate((el) => ((el as HTMLVideoElement).muted = true));
		// Browser blocks autoplay, so we manually play it here. For some reason,
		// you need to click and play it manually for it to actually work.
		await vid.click();
		await vid.evaluate((el) => (el as HTMLVideoElement).play());
		const firstTime = await page.evaluate(getTime);

		// Navigate to page 2
		await page.click('#click-two');
		const vid2 = page.locator('#video-two');
		await expect(vid2).toBeVisible();
		await expect(async () => {
			const secondTime = await page.evaluate(getTime);
			expect(secondTime).toBeGreaterThan(firstTime);
		}).toPass();
	});

	test('persisted <video> keeps its DOM identity across navigation (not re-created by media reification)', async ({
		page,
		astro,
	}) => {
		// Regression for #17749: reifyMediaElements() used to replace every <video>/<audio>
		// of the new body, including the live one carried over via transition:persist.
		// An expando survives the swap only if the element itself survived.
		await page.goto(astro.resolveUrl('/video-one'));
		const vid = page.locator('video');
		await expect(vid).toBeVisible();
		await vid.evaluate(
			(el) => ((el as HTMLVideoElement & { __persisted?: string }).__persisted = 'yes'),
		);

		await page.click('#click-two');
		await expect(page.locator('#video-two')).toBeVisible();
		const marker = await page.evaluate(
			() =>
				(document.querySelector('video') as (HTMLVideoElement & { __persisted?: string }) | null)
					?.__persisted,
		);
		expect(marker).toBe('yes');
	});

	test('media inside a persisted subtree keep their identity even when the inner persist container has no counterpart', async ({
		page,
		astro,
	}) => {
		// The outer container is matched on page 2, the inner one is not — it travels as a
		// descendant. Media there were live before the swap and must not be reified.
		await page.goto(astro.resolveUrl('/nested-persist-one'));
		const vid = page.locator('#nested-video');
		await expect(vid).toBeVisible();
		await vid.evaluate(
			(el) => ((el as HTMLVideoElement & { __persisted?: string }).__persisted = 'yes'),
		);

		await page.click('#click-two');
		await expect(page.locator('#nested-two')).toBeVisible();
		const marker = await page.evaluate(
			() =>
				(
					document.querySelector('#nested-video') as
						| (HTMLVideoElement & { __persisted?: string })
						| null
				)?.__persisted,
		);
		expect(marker).toBe('yes');
		// The placeholder of page 2 was replaced by the carried-over subtree.
		await expect(page.locator('#nested-placeholder')).toHaveCount(0);
	});

	test('reified <video muted> preserves the muted IDL property after navigation', async ({
		page,
		astro,
	}) => {
		// Regression for #18152: reifyMediaElements() copies the muted content attribute
		// via setAttribute(), but Chrome does not sync it to video.muted on script-created
		// elements. The fix explicitly sets the property after cloning attributes.
		await page.goto(astro.resolveUrl('/one'));
		await page.click('#click-video-muted');
		const vid = page.locator('#muted-vid');
		await expect(vid).toBeVisible();
		const muted = await vid.evaluate((el) => (el as HTMLVideoElement).muted);
		expect(muted).toBe(true);
	});

	test('React Islands can persist using transition:persist', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/island-one'));
		let cnt = page.locator('.counter pre');
		await expect(cnt).toHaveText('5');

		const counter = page.locator('.counter');
		await waitForHydrate(page, counter);
		await page.click('.increment');
		await expect(cnt).toHaveText('6');

		// Navigate to page 2
		await page.click('#click-two');
		const p = page.locator('#island-two');
		await expect(p).toBeVisible();
		cnt = page.locator('.counter pre');
		// Count should remain
		await expect(cnt).toHaveText('6');

		// Props should have changed
		const pageTitle = page.locator('.page');
		await expect(pageTitle).toHaveText('Island 2');
	});

	test('Solid Islands can persist using transition:persist', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/island-solid-one'));
		let cnt = page.locator('.counter pre');
		await expect(cnt).toHaveText('A0');

		const counter = page.locator('.counter');
		await waitForHydrate(page, counter);
		await page.click('.increment');
		await expect(cnt).toHaveText('A1');

		// Navigate to page 2
		await page.click('#click-two');
		let p = page.locator('#island-two');
		await expect(p).toBeVisible();
		cnt = page.locator('.counter pre');
		// Count should remain, but the prefix should be updated
		await expect(cnt).toHaveText('B1!');

		await page.click('#click-one');
		p = page.locator('#island-one');
		await expect(p).toBeVisible();
		cnt = page.locator('.counter pre');
		// Count should remain, but the postfix should be removed again (to test unsetting props)
		await expect(cnt).toHaveText('A1');
	});

	test('Svelte Islands can persist using transition:persist', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/island-svelte-one'));
		let cnt = page.locator('.counter pre');
		await expect(cnt).toHaveText('A0');

		const counter = page.locator('.counter');
		await waitForHydrate(page, counter);
		await page.click('.increment');
		await expect(cnt).toHaveText('A1');

		// Navigate to page 2
		await page.click('#click-two');
		let p = page.locator('#island-two');
		await expect(p).toBeVisible();
		cnt = page.locator('.counter pre');
		// Count should remain, but the prefix should be updated
		await expect(cnt).toHaveText('B1');
	});

	test('Vite styles keep HMR after returning to a route', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);
		await page.goto(astro.resolveUrl('/one'));
		await page.click('#click-svelte-styles');

		const nestedMessage = page.locator('.nested-message');
		const pageTitle = page.locator('#island-one');
		await expect(nestedMessage).toHaveCSS('background-color', 'rgb(128, 0, 0)');
		await expect(pageTitle).toHaveCSS('color', 'rgb(0, 0, 255)');

		const nestedSvelteStyles = page.locator('style[data-vite-dev-id*="SvelteMessage.svelte"]');
		const cssStyles = page.locator('style[data-vite-dev-id*="client-router-hmr.css"]');
		await expect(nestedSvelteStyles).toHaveCount(1);
		await expect(cssStyles).toHaveCount(1);
		const nestedSvelteStyle = nestedSvelteStyles.first();
		const cssStyle = cssStyles.first();
		await nestedSvelteStyle.evaluate((element) => (element.dataset.hmrStyle = 'nested-svelte'));
		await cssStyle.evaluate((element) => (element.dataset.hmrStyle = 'css'));

		await page.click('#click-away');
		await expect(page.locator('#one')).toHaveText('Page 1');
		await page.goBack();
		await expect(pageTitle).toBeVisible();

		await expect(page.locator('style[data-hmr-style="nested-svelte"]')).toHaveCount(1);
		await expect(page.locator('style[data-hmr-style="css"]')).toHaveCount(1);

		await astro.editFile('./src/components/SvelteMessage.svelte', (contents) =>
			contents.replace('background-color: maroon', 'background-color: navy'),
		);
		await expect(nestedMessage).toHaveCSS('background-color', 'rgb(0, 0, 128)');

		await astro.editFile('./src/components/client-router-hmr.css', (contents) =>
			contents.replace('color: blue', 'color: red'),
		);
		await expect(pageTitle).toHaveCSS('color', 'rgb(255, 0, 0)');
		await expectLoads(1);
	});

	test('Vite style nodes receive updated contents during head swaps', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);
		await page.goto(astro.resolveUrl('/island-svelte-one'));

		const cssStyle = page.locator('style[data-vite-dev-id*="client-router-hmr.css"]');
		await expect(cssStyle).toHaveCount(1);
		await cssStyle.evaluate((element) => (element.dataset.hmrStyle = 'css'));
		await page.evaluate(() => {
			document.addEventListener(
				'astro:before-swap',
				(event) => {
					const incomingStyle = event.newDocument.querySelector<HTMLStyleElement>(
						'style[data-vite-dev-id*="client-router-hmr.css"]',
					);
					if (incomingStyle) incomingStyle.textContent += '#island-two { color: red; }';
				},
				{ once: true },
			);
		});

		await page.click('#click-two');
		await expect(page.locator('#island-two')).toHaveCSS('color', 'rgb(255, 0, 0)');
		await expect(page.locator('style[data-hmr-style="css"]')).toHaveCount(1);
		await expectLoads(1);
	});

	test('Vue Islands can persist using transition:persist', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/island-vue-one'));
		let cnt = page.locator('.counter pre');
		await expect(cnt).toHaveText('AA0');

		const counter = page.locator('.counter');
		await waitForHydrate(page, counter);
		await page.click('.increment');
		await expect(cnt).toHaveText('AA1');

		// Navigate to page 2
		await page.click('#click-two');
		const p = page.locator('#island-two');
		await expect(p).toBeVisible();
		cnt = page.locator('.counter pre');
		// Count should remain, but the prefix should be updated
		await expect(cnt).toHaveText('BB1');
	});

	test('Vue Islands with a single root element can persist using transition:persist', async ({
		page,
		astro,
	}) => {
		const errors: Error[] = [];
		page.on('pageerror', (err) => errors.push(err));

		await page.goto(astro.resolveUrl('/island-vue-single-root-one'));
		const counter = page.locator('.single-root-counter');
		await waitForHydrate(page, counter);
		await page.click('.increment');
		await expect(page.locator('.single-root-counter pre')).toHaveText('1');

		await page.click('#click-two');
		await expect(page.locator('#island-two')).toBeVisible();
		await expect(page).toHaveURL(/\/island-vue-single-root-two$/);
		await expect(page.locator('astro-island .single-root-counter pre')).toHaveText('1');
		expect(errors).toEqual([]);
	});

	test('transition:persist-props prevents props from changing', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/island-one?persist'));

		// Navigate to page 2
		await page.click('#click-two');
		const p = page.locator('#island-two');
		await expect(p).toBeVisible();

		// Props should have changed
		const pageTitle = page.locator('.page');
		await expect(pageTitle).toHaveText('Island 1');
	});

	test('transition:persist-props=false makes props update', async ({ page, astro }) => {
		// Go to page 2
		await page.goto(astro.resolveUrl('/island-two'));

		// Navigate to page 1
		await page.click('#click-one');
		const p = page.locator('#island-one');
		await expect(p).toBeVisible();

		// Props should have changed
		const pageTitle = page.locator('.page');
		await expect(pageTitle).toHaveText('Island 1');
	});

	test('Scripts are only executed once', async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// go to page 2
		await page.click('#click-two');
		const article = page.locator('#twoarticle');
		await expect(article, 'should have script content').toHaveText('works');

		// Go back to page 1
		await page.goBack();
		p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// Go to page 8
		await page.click('#click-eight');
		const article8 = page.locator('#eight');
		await expect(article8, 'should have content').toHaveText('Page 8');

		// Go back to page 1
		await page.goBack();
		p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		const meta = page.locator('[name="script-executions"]');
		await expect(meta).toHaveAttribute('content', '0');
	});

	test('Navigating to the same path but with different query params should result in transition', async ({
		page,
		astro,
	}) => {
		const expectLoads = collectLoads(page);

		// Go to page 1
		await page.goto(astro.resolveUrl('/query'));
		let p = page.locator('#query-page');
		await expect(p, 'should have content').toHaveText('Page 1');
		await expectLoads(1);

		// go to page 2
		await page.click('#click-two');
		p = page.locator('#query-page');
		await expect(p, 'should have content').toHaveText('Page 2');
		await expectLoads(1);
	});

	test('Importing ClientRouter w/o using the component must not mess with history', async ({
		page,
		astro,
	}) => {
		const expectLoads = collectLoads(page);

		// Go to the half baked page
		await page.goto(astro.resolveUrl('/half-baked'));
		let p = page.locator('#half-baked');
		await expect(p, 'should have content').toHaveText('Half Baked');

		// click a hash link to navigate further down the page
		await page.click('#click-hash');
		// still on page
		p = page.locator('#half-baked');
		await expect(p, 'should have content').toHaveText('Half Baked');

		// go back within same page without reloading
		await page.goBack();
		p = page.locator('#half-baked');
		await expect(p, 'should have content').toHaveText('Half Baked');

		// There should be only 1 page load. No additional loads for going back on same page
		await expectLoads(1);
	});

	test('Navigation also swaps the attributes of the document root', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/some-attributes'));
		let p = page.locator('#heading');
		await expect(p, 'should have content').toHaveText('Page with some attributes');

		let h = page.locator('html');
		await expect(h, 'should have content').toHaveAttribute('lang', 'en');

		await page.click('#click-other-attributes');
		p = page.locator('#heading');
		await expect(p, 'should have content').toHaveText('Page with other attributes');

		h = page.locator('html');
		await expect(h, 'should have content').toHaveAttribute('lang', 'es');
		await expect(h, 'should have content').toHaveAttribute('style', 'background-color: green');
		await expect(h, 'should have content').toHaveAttribute('data-other-name', 'value');
		await expect(h, 'should have content').toHaveAttribute('data-astro-fake', 'value');
		await expect(h, 'should have content').toHaveAttribute('data-astro-transition', 'forward');
		await expect(h, 'should have swap rest of data-astro-* attributes').toHaveAttribute(
			'data-astro-transition-scope',
			'scope-y',
		);
		await expect(h, 'should be absent').not.toHaveAttribute('class', /.*/);
	});

	test('Link with data-astro-reload attribute should trigger page load, no transition', async ({
		page,
		astro,
	}) => {
		const expectLoads = collectLoads(page);

		// Go to page 4
		await page.goto(astro.resolveUrl('/four'));
		let p = page.locator('#four');
		await expect(p, 'should have content').toHaveText('Page 4');
		await expectLoads(1);

		// go to page 2
		await page.click('#click-two');
		p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');
		await expectLoads(2);

		// go to next page
		await page.click('#click-longpage');
		await expectLoads(2);
	});

	test('Link with download attribute should trigger download, no transition', async ({
		page,
		astro,
	}) => {
		// Go to page 4
		await page.goto(astro.resolveUrl('/four'));
		let p = page.locator('#four');
		await expect(p, 'should have content').toHaveText('Page 4');

		// Start waiting for download before clicking. Note no await.
		const downloadPromise = page.waitForEvent('download', { timeout: 4000 });
		await page.click('#click-logo');
		await downloadPromise;
	});

	test('data-astro-reload not required for non-html content', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		// Go to page 4
		await page.goto(astro.resolveUrl('/four'));
		let p = page.locator('#four');
		await expect(p, 'should have content').toHaveText('Page 4');
		await expectLoads(1);

		await page.click('#click-svg');
		p = page.locator('svg');
		await expect(p).toBeVisible();
		await expectLoads(2);
	});

	test('Scroll position is restored on back navigation from page w/o ClientRouter', async ({
		page,
		astro,
	}) => {
		// Go to middle of long page
		await page.goto(astro.resolveUrl('/long-page#click-external'));

		let locator = page.locator('#click-external');
		await expect(locator).toBeInViewport();

		// Go to a page that has not enabled ClientRouter
		await page.click('#click-external');
		locator = page.locator('#three');
		await expect(locator).toHaveText('Page 3');

		// Scroll back to long page
		await page.goBack();
		locator = page.locator('#click-external');
		await expect(locator).toBeInViewport();
	});

	test("Non transition navigation doesn't loose handlers", async ({ page, astro }) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// go to page 3
		await page.click('#click-three');
		p = page.locator('#three');
		await expect(p, 'should have content').toHaveText('Page 3');

		// go to page 5
		await page.click('#click-five');
		p = page.locator('#five');
		await expect(p, 'should have content').toHaveText('Page 5');

		await page.goBack();
		p = page.locator('#three');
		await expect(p, 'should have content').toHaveText('Page 3');

		await page.goBack();
		p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
	});

	test('Moving to a page which redirects to another', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// go to page 2
		await page.click('#click-redirect-two');
		p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');

		// go back
		await page.goBack();
		p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// There should only be the initial page load and two normal transitions
		await expectLoads(1);
	});

	test('Hash part of the target URL is preserved during server redirect', async ({
		page,
		astro,
	}) => {
		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// go to page 2
		await page.click('#click-redirect-two-hash');
		p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');

		const Y = await page.evaluate(() => window.scrollY);
		expect(Y, 'The target is further down the page').toBeGreaterThan(0);
	});

	test('Redirect to external site causes page load', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
		await expectLoads(1);

		// go to external page
		await page.click('#click-redirect-external');
		await page.waitForURL('https://example.com/', { waitUntil: 'commit', timeout: 5000 });
		await expect(page, 'should have content').toHaveTitle('Example Domain');
		await expectLoads(2);
	});

	test('Cross origin redirects do not raise errors', async ({ page, astro, browserName }) => {
		const errors: Error[] = [];
		page.on('pageerror', (error) => errors.push(error));
		const consoleErrors: { text: string; url: string }[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') {
				consoleErrors.push({ text: message.text(), url: message.location().url });
			}
		});
		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		await page.click('#click-redirect');
		p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');

		const origin = new URL(astro.resolveUrl('/one')).origin;
		const target = page.url();
		expect(new URL(target).origin).not.toBe(origin);
		expect(errors).toEqual([]);
		const unexpected = consoleErrors.filter(({ text, url }) => {
			if (browserName === 'firefox') {
				return (
					text !==
					`[JavaScript Error: "Cross-Origin Request Blocked: The Same Origin Policy disallows reading the remote resource at ${target}. (Reason: CORS header ‘Access-Control-Allow-Origin’ missing). Status code: 403."]`
				);
			}
			if (browserName === 'chromium') {
				if (url === target && text === 'Failed to load resource: net::ERR_FAILED') return false;
				return (
					text !==
					`Access to fetch at '${target}' (redirected from '${origin}/redirect') from origin '${origin}' has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present on the requested resource.`
				);
			}
			return true;
		});
		expect(unexpected).toEqual([]);
	});

	test('client:only styles are retained on transition (1/2)', async ({ page, astro }) => {
		const totalExpectedStyles = 9;

		await page.goto(astro.resolveUrl('/client-only-one'));
		let msg = page.locator('.counter-message');
		await expect(msg).toHaveText('message here');

		let styles = await page.locator('style').all();
		expect(styles.length).toEqual(totalExpectedStyles);

		await page.click('#click-two');

		let pageTwo = page.locator('#page-two');
		await expect(pageTwo, 'should have content').toHaveText('Page 2');

		styles = await page.locator('style').all();
		expect(styles.length, 'style count has not changed').toEqual(totalExpectedStyles);
	});

	test('client:only styles are retained on transition (2/2)', async ({ page, astro }) => {
		const totalExpectedStyles_page_three = 11;
		const totalExpectedStyles_page_four = 9;

		await page.goto(astro.resolveUrl('/client-only-three'));
		let msg = page.locator('#name');
		await expect(msg).toHaveText('client-only-three');
		await waitForHydrate(page, page.getByText('Vue'));
		await waitForHydrate(page, page.getByText('Svelte'));

		let styles = await page.locator('style').all();
		expect(styles.length).toEqual(totalExpectedStyles_page_three);

		await page.click('#click-four');

		let pageTwo = page.locator('#page-four');
		await expect(pageTwo, 'should have content').toHaveText('Page 4');

		styles = await page.locator('style').all();
		expect(styles.length, 'style count has not changed').toEqual(totalExpectedStyles_page_four);
	});

	test('Horizontal scroll position restored on back button', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/wide-page'));
		let article = page.locator('#widepage');
		await expect(article, 'should have script content').toBeVisible();

		let locator = page.locator('#click-one');
		await expect(locator).not.toBeInViewport();

		await page.click('#click-right');
		locator = page.locator('#click-one');
		await expect(locator).toBeInViewport();
		locator = page.locator('#click-top');
		await expect(locator).toBeInViewport();

		await page.click('#click-one');
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		await page.goBack();
		locator = page.locator('#click-one');
		await expect(locator).toBeInViewport();

		locator = page.locator('#click-top');
		await expect(locator).toBeInViewport();

		await page.click('#click-top');
		locator = page.locator('#click-one');
		await expect(locator).not.toBeInViewport();
	});

	test('Use the client side router', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/six'));
		// page six loads the router and automatically uses the router to navigate to page 1
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// nudge to jump to page 2
		await page.evaluate(() => {
			window.dispatchEvent(new Event('jumpToTwo'));
		});
		p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');

		// jump to page 3
		await page.evaluate(() => {
			// get the router from its fixture park position
			const navigate = window.clientSideRouterForTestsParkedHere!;
			navigate('/three');
		});
		p = page.locator('#three');
		await expect(p, 'should have content').toHaveText('Page 3');

		// go back
		await page.goBack();
		p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');

		// no bad things happen when we revisit redirecting to page 6
		await page.goto(astro.resolveUrl('/six'));
		p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
	});

	test('Use the client side router in framework components', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/client-load'));

		// the button is set to navigate() to /two
		const button = page.locator('#react-client-load-navigate-button');

		await expect(button, 'should have content').toHaveText('Navigate to `/two`');
		await waitForHydrate(page, button);

		await button.click();

		const p = page.locator('#two');

		await expect(p, 'should have content').toHaveText('Page 2');
	});

	test('body inline scripts do not re-execute on navigation', async ({ page, astro }) => {
		const errors: Error[] = [];
		page.addListener('pageerror', (err) => {
			errors.push(err);
		});

		await page.goto(astro.resolveUrl('/inline-script-one'));
		let article = page.locator('#counter');
		await expect(article, 'should have script content').toBeVisible();

		await page.click('#click-one');

		article = page.locator('#counter');
		await expect(article, 'should have script content').toHaveText('Count: 3');

		expect(errors).toHaveLength(0);
	});

	test('replace history', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/one'));

		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// go to page 2
		await page.click('#click-two');
		p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');

		// replace with long page
		await page.click('#click-longpage');
		let article = page.locator('#longpage');
		await expect(article, 'should have script content').toBeVisible();

		// one step back == #1
		await page.goBack();
		p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
	});

	test('CSR replace history', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/six'));
		// page six loads the router and automatically uses the router to navigate to page 1
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// goto #2
		await page.evaluate(() => {
			window.clientSideRouterForTestsParkedHere!('/two', { history: 'auto' });
		});
		p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');

		// replace with long page
		await page.evaluate(() => {
			window.clientSideRouterForTestsParkedHere!('/long-page', { history: 'replace' });
		});
		let article = page.locator('#longpage');
		await expect(article, 'should have script content').toBeVisible();

		// one step back == #1
		await page.goBack();
		p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
	});

	test('Keep focus on transition', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/page-with-persistent-form'));
		let locator = page.locator('h2');
		await expect(locator, 'should have content').toHaveText('Form 1');

		locator = page.locator('#input');
		await locator.type('Hello');
		await expect(locator).toBeFocused();
		await locator.press('Enter');

		await page.waitForURL(/.*name=Hello/);
		locator = page.locator('h2');
		await expect(locator, 'should have content').toHaveText('Form 1');
		locator = page.locator('#input');
		await expect(locator).toBeFocused();

		await locator.type(' World');
		await expect(locator).toHaveValue('Hello World');
	});

	test('form POST that redirects to another page is handled', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		await page.goto(astro.resolveUrl('/form-one'));

		let locator = page.locator('h2');
		await expect(locator, 'should have content').toHaveText('Contact Form');
		await expectLoads(1);

		// Submit the form
		await page.click('#submit');
		const span = page.locator('#contact-name');
		await expect(span, 'should have content').toHaveText('Testing');
		// There should be only 1 page load. No additional loads for the form submission
		await expectLoads(1);
	});

	test('form POST that action for cross-origin is opt-out', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/form-five'));
		page.on('request', (request) => {
			if (request.isNavigationRequest()) {
				expect(request.method()).toBe('POST');
			}
		});
		// Submit the form
		await page.click('#submit');
	});

	test('form GET that redirects to another page is handled', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		await page.goto(astro.resolveUrl('/form-one?method=get'));

		let locator = page.locator('h2');
		await expect(locator, 'should have content').toHaveText('Contact Form');
		await expectLoads(1);

		// Submit the form
		await page.click('#submit');
		const span = page.locator('#contact-name');
		await expect(span, 'should have content').toHaveText('Testing');
		// There should be only 1 page load. No additional loads for the form submission
		await expectLoads(1);
	});

	test('form POST when there is an error shows the error', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		await page.goto(astro.resolveUrl('/form-one?throw'));

		let locator = page.locator('h2');
		await expect(locator, 'should have content').toHaveText('Contact Form');
		await expectLoads(1);

		// Submit the form
		await page.click('#submit');
		const overlay = page.locator('vite-error-overlay');
		await expect(overlay).toBeVisible();
		// There should be only 1 page load. No additional loads for the form submission
		await expectLoads(1);
	});

	test('form POST defaults to multipart/form-data (Astro 4.x compatibility)', async ({
		page,
		astro,
	}) => {
		const expectLoads = collectLoads(page);

		const postedEncodings: string[] = [];

		await page.route('**/contact', async (route) => {
			const request = route.request();

			if (request.method() === 'POST') {
				postedEncodings.push(request.headers()['content-type'].split(';')[0]);
			}

			await route.continue();
		});

		await page.goto(astro.resolveUrl('/form-one'));

		// Submit the form
		await page.click('#submit');
		const span = page.locator('#contact-name');
		await expect(span, 'should have content').toHaveText('Testing');
		// There should be only 1 page load. No additional loads for the form submission
		await expectLoads(1);

		expect(
			postedEncodings,
			'There should be 1 POST, with encoding set to `multipart/form-data`',
		).toEqual(['multipart/form-data']);
	});

	for (const source of ['no source element', 'a source element outside of a form']) {
		test(`navigate() with formData and ${source} sends a POST request`, async ({ page, astro }) => {
			const expectLoads = collectLoads(page);

			await page.goto(astro.resolveUrl('/six'));
			// page six loads the router and automatically uses the router to navigate to page 1
			await expect(page.locator('#one'), 'should have content').toHaveText('Page 1');

			const posted = page.waitForRequest(
				(request) => request.url().endsWith('/contact') && request.method() === 'POST',
			);
			await page.evaluate((hasSource) => {
				const formData = new FormData();
				formData.set('name', 'Testing');
				const sourceElement = hasSource ? document.querySelector('#one')! : undefined;
				window.clientSideRouterForTestsParkedHere!('/contact', { formData, sourceElement });
			}, source !== 'no source element');

			expect((await posted).headers()['content-type']).toContain('multipart/form-data');
			await expect(page.locator('#contact-name'), 'should have content').toHaveText('Testing');
			// There should be only 1 page load. No additional loads for the form submission
			await expectLoads(1);
		});
	}

	test('form POST respects enctype attribute', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		const postedEncodings: string[] = [];

		await page.route('**/contact', async (route) => {
			const request = route.request();

			if (request.method() === 'POST') {
				postedEncodings.push(request.headers()['content-type'].split(';')[0]);
			}

			await route.continue();
		});

		await page.goto(
			astro.resolveUrl(
				`/form-one?${new URLSearchParams({ enctype: 'application/x-www-form-urlencoded' })}`,
			),
		);
		await expectLoads(1);

		// Submit the form
		await page.click('#submit');
		const span = page.locator('#contact-name');
		await expect(span, 'should have content').toHaveText('Testing');
		// There should be only 1 page load. No additional loads for the form submission
		await expectLoads(1);

		expect(
			postedEncodings,
			'There should be 1 POST, with encoding set to `multipart/form-data`',
		).toEqual(['application/x-www-form-urlencoded']);
	});

	test('form POST that includes an input with name action should not override action', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/form-six'));
		page.on('request', (request) => {
			if (request.isNavigationRequest()) {
				expect(request.url()).toContain('/bar');
			}
		});
		// Submit the form
		await page.click('#submit');
	});

	test('form without method that includes an input with name method should not override default method', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/form-seven'));
		page.on('request', (request) => {
			if (request.isNavigationRequest()) {
				expect(request.method()).toBe('GET');
			}
		});
		// Submit the form
		await page.click('#submit');
	});

	test('form with hash in url should still submit', async ({ page, astro }) => {
		let navigated;
		await page.goto(astro.resolveUrl('/form-with-hash#test'));
		page.on('request', (request) => {
			// Vite HMR request
			if (request.resourceType() !== 'websocket') {
				expect(request.method()).toBe('POST');
				navigated = true;
			}
		});
		// Submit the form
		await page.click('#submit');
		expect(navigated).toBe(true);
	});

	test('Route announcer is invisible on page transition', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/no-directive-one'));

		let locator = page.locator('#one');
		await expect(locator, 'should have content').toHaveText('One');

		await page.click('a');
		locator = page.locator('#two');
		await expect(locator, 'should have content').toHaveText('Two');

		let announcer = page.locator('.astro-route-announcer');
		await expect(announcer, 'should have content').toHaveCSS('width', '1px');
	});

	test('should prefetch on hover by default', async ({ page, astro }) => {
		/** @type {string[]} */
		const reqUrls: string[] = [];
		page.on('request', (request) => {
			// Vite HMR request
			if (request.resourceType() !== 'websocket') {
				reqUrls.push(new URL(request.url()).pathname);
			}
		});
		await page.goto(astro.resolveUrl('/prefetch'));
		expect(reqUrls).not.toContainEqual('/one');
		await page.locator('#prefetch-one').hover();
		await page.waitForEvent('request'); // wait prefetch request
		expect(reqUrls).toContainEqual('/one');
	});

	test('form POST with no action handler', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		await page.goto(astro.resolveUrl('/form-two'));

		let locator = page.locator('h2');
		await expect(locator, 'should have content').toHaveText('Contact Form');
		await expectLoads(1);

		// Submit the form
		await page.click('#submit');
		const span = page.locator('#contact-name');
		await expect(span, 'should have content').toHaveText('Testing');
		// There should be only 1 page load. No additional loads for the form submission
		await expectLoads(1);
	});

	test('forms are overridden by formmethod and formaction', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/form-three'));

		let locator = page.locator('h2');
		await expect(locator, 'should have content').toHaveText('Contact Form');

		// Submit the form
		await page.click('#submit');
		const result = page.locator('#three-result');
		await expect(result, 'should have content').toHaveText('Got: Testing');
	});

	for (const id of ['target', 'formtarget-blank']) {
		test(`form with ${id} opens the response in a new tab`, async ({ page, astro }) => {
			await page.goto(astro.resolveUrl('/form-submitter'));

			const popup = page.waitForEvent('popup', { timeout: 10_000 });
			await page.click(`#${id}`);
			await expect((await popup).locator('#contact-name')).toHaveText('Testing');
			await expect(page.locator('h2'), 'should stay on the page').toHaveText('Contact Form');
		});
	}

	test('formtarget="_self" overrides the target of the form', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		await page.goto(astro.resolveUrl('/form-submitter'));
		await page.click('#formtarget-self');
		await expect(page.locator('#contact-name'), 'should have content').toHaveText('Testing');
		await expectLoads(1);
	});

	test('formmethod is case-insensitive', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		await page.goto(astro.resolveUrl('/form-submitter'));
		const submission = page.waitForRequest((request) => request.url().includes('/contact'));
		await page.click('#formmethod');
		expect((await submission).method()).toBe('GET');
		await expect(page.locator('#contact-name'), 'should have content').toHaveText('Testing');
		await expectLoads(1);
	});

	test('form GET supports a relative formaction', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/form-submitter'));
		const submission = page.waitForRequest((request) => request.url().includes('/contact'));
		await page.click('#formaction');
		expect((await submission).isNavigationRequest(), 'should not reload the page').toBe(false);
		await expect(page.locator('#contact-name'), 'should have content').toHaveText('Testing');
	});

	test('click on an svg anchor should trigger navigation', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		await page.goto(astro.resolveUrl('/non-html-anchor'));
		let locator = page.locator('#insidesvga');
		await expect(locator, 'should have attribute').toHaveAttribute('x', '10');
		await page.click('#svga');
		const p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');
		await expectLoads(1);
	});

	test('click inside an svg anchor should trigger navigation', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		await page.goto(astro.resolveUrl('/non-html-anchor'));
		let locator = page.locator('#insidesvga');
		await expect(locator, 'should have content').toHaveText('text within a svga');
		await page.click('#insidesvga');
		const p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');
		await expectLoads(1);
	});

	test('click on an area in an image map should trigger navigation', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		await page.goto(astro.resolveUrl('/non-html-anchor'));
		let locator = page.locator('#area');
		await expect(locator, 'should have attribute').toHaveAttribute('shape', 'default');
		await page.click('#logo');
		const p = page.locator('#two');
		await expect(p, 'should have content').toHaveText('Page 2');
		await expectLoads(1);
	});

	test('Submitter with a name property is included in form data', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/form-four'));

		let locator = page.locator('h2');
		await expect(locator, 'should have content').toHaveText('Voting Form');

		// Submit the form
		const expected = page.url() + '?stars=3';
		await page.click('#three');
		await expect(page).toHaveURL(expected);
	});

	test('Dialog using form with method of "dialog" should not trigger navigation', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/dialog'));

		const requests: string[] = [];
		page.on('request', (request) => {
			if (request.isNavigationRequest()) {
				requests.push(`${request.method()} ${request.url()}`);
			}
		});

		await page.click('#open');
		await expect(page.locator('dialog')).toHaveAttribute('open');
		await page.click('#close');
		await expect(page.locator('dialog')).not.toHaveAttribute('open');

		expect(requests).toHaveLength(0);
	});

	test('view transition should also work with 404 page', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		// Go to page 1
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');

		// go to 404
		await page.click('#click-404');
		p = page.locator('#FourOhFour');
		await expect(p, 'should have content').toHaveText('Page not found');

		await expectLoads(1);
	});

	test('custom elements can trigger a view transition', async ({ page, astro }) => {
		const expectLoads = collectLoads(page);

		await page.goto(astro.resolveUrl('/one'));
		await expect(page.locator('#one'), 'should have content').toHaveText('Page 1');
		// go to page 2
		await page.click('#custom-click-two');
		await expect(page.locator('#two'), 'should have content').toHaveText('Page 2');

		await expectLoads(1);
	});

	test('transition:name should be escaped correctly', async ({ page, astro }) => {
		// view-transition-name errors on browser w/o native support
		if (!(await nativeViewTransition(page))) return;
		const expectedAnimations = new Set();
		const checkName = async (selector: string, name: string) => {
			expectedAnimations.add(name);
			await expect(page.locator(selector), 'should be escaped correctly').toHaveCSS(
				'view-transition-name',
				name,
			);
		};

		page.on('console', (msg) => {
			if (msg.text().startsWith('anim: ')) {
				const split = msg.text().split(' ', 2);
				expectedAnimations.delete(split[1]);
			}
		});

		await page.goto(astro.resolveUrl('/transition-name'));

		await checkName('#one', 'front-end');
		await checkName('#two', '开源');
		await checkName('#three', '开a源');
		await checkName('#four', 'c开a源c');
		await checkName('#five', 'オープンソース');
		await checkName('#six', '开_24源');
		await checkName('#seven', '开_2e源');
		await checkName('#eight', '🐎👱❤');
		await checkName('#nine', '_--9');
		await checkName('#ten', '_10');
		await checkName('#eleven', '_-11');
		await checkName('#twelve', '__23_21_20_2f');
		await checkName('#thirteen', '___01____02______');
		await checkName(
			'#batch0',
			'__00_01_02_03_04_05_06_07_08_09_0a_0b_0c_0d_0e_0f_10_11_12_13_14_15_16_17_18_19_1a_1b_1c_1d_1e_1f',
		);
		await checkName(
			'#batch1',
			'__20_21_22_23_24_25_26_27_28_29_2a_2b_2c-_2e_2f0123456789_3a_3b_3c_3d_3e_3f',
		);
		await checkName('#batch2', '__40ABCDEFGHIJKLMNOPQRSTUVWXYZ_5b_5c_5d_5e__');
		await checkName('#batch3', '__60abcdefghijklmnopqrstuvwxyz_7b_7c_7d_7e_7f');
		await checkName(
			'#batch4',
			'\x80\x81\x82\x83\x84\x85\x86\x87\x88\x89\x8a\x8b\x8c\x8d\x8e\x8f\x90\x91\x92\x93\x94\x95\x96\x97\x98\x99\x9a\x9b\x9c\x9d\x9e\x9f',
		);
		await checkName(
			'#batch5',
			'\xa0\xa1\xa2\xa3\xa4\xa5\xa6\xa7\xa8\xa9\xaa\xab\xac\xad\xae\xaf\xb0\xb1\xb2\xb3\xb4\xb5\xb6\xb7\xb8\xb9\xba\xbb\xbc\xbd\xbe\xbf',
		);
		await checkName(
			'#batch6',
			'\xc0\xc1\xc2\xc3\xc4\xc5\xc6\xc7\xc8\xc9\xca\xcb\xcc\xcd\xce\xcf\xd0\xd1\xd2\xd3\xd4\xd5\xd6\xd7\xd8\xd9\xda\xdb\xdc\xdd\xde\xdf',
		);
		await checkName(
			'#batch7',
			'\xe0\xe1\xe2\xe3\xe4\xe5\xe6\xe7\xe8\xe9\xea\xeb\xec\xed\xee\xef\xf0\xf1\xf2\xf3\xf4\xf5\xf6\xf7\xf8\xf9\xfa\xfb\xfc\xfd\xfe\xff',
		);

		await page.click('#navigate');
		await expect
			.poll(() => expectedAnimations.size, {
				message: 'all animations for transition:names should have been found',
			})
			.toEqual(0);
	});

	test('transition:persist persists selection', async ({ page, astro }) => {
		let text = '';
		page.on('console', (msg) => {
			text = msg.text();
		});
		await page.goto(astro.resolveUrl('/persist-1'));
		await expect(page.locator('#one'), 'should have content').toHaveText('Persist 1');
		// go to page 2
		await page.press('input[name="name"]', 'Enter');
		await expect(page.locator('#two'), 'should have content').toHaveText('Persist 2');
		expect(text).toBe('true some cool text 5 9');

		await page.goBack();
		await expect(page.locator('#one'), 'should have content').toHaveText('Persist 1');
		expect(text).toBe('true true');
	});

	test('transition:persist preserves canvas pixel data across navigation', async ({
		page,
		astro,
	}) => {
		// Page 1 draws a red rectangle on a persisted canvas
		await page.goto(astro.resolveUrl('/canvas-persist-one'));
		await expect(page.locator('#canvas-one')).toHaveText('Canvas Page 1');

		// Verify the red rectangle was drawn (pixel at 20,20 should be red)
		const beforePixel = await page.$eval('#my-canvas', (c) => {
			const ctx = (c as HTMLCanvasElement).getContext('2d')!;
			const pixel = ctx.getImageData(20, 20, 1, 1).data;
			return [pixel[0], pixel[1], pixel[2], pixel[3]];
		});
		expect(beforePixel).toEqual([255, 0, 0, 255]);

		// Navigate via client-side link (View Transitions swap runs)
		await page.click('#click-two');
		await expect(page.locator('#canvas-two')).toHaveText('Canvas Page 2');

		// The persisted canvas should retain its pixel data
		const afterPixel = await page.$eval('#my-canvas', (c) => {
			const ctx = (c as HTMLCanvasElement).getContext('2d')!;
			const pixel = ctx.getImageData(20, 20, 1, 1).data;
			return [pixel[0], pixel[1], pixel[2], pixel[3]];
		});
		expect(afterPixel).toEqual([255, 0, 0, 255]);
	});

	test('transition:persist drops elements without matching target in new page', async ({
		page,
		astro,
	}) => {
		// Canvas page has a canvas with transition:persist="my-canvas"
		await page.goto(astro.resolveUrl('/canvas-persist-one'));
		await expect(page.locator('#canvas-one')).toHaveText('Canvas Page 1');
		expect(await page.locator('#my-canvas').count()).toBe(1);

		// Navigate via client-side link to a page WITHOUT a matching persist target
		await page.click('#click-no-canvas');
		await expect(page.locator('#one')).toHaveText('Page 1');

		// The persisted canvas should NOT appear on the new page
		expect(await page.locator('#my-canvas').count()).toBe(0);
	});

	test('it should be easy to define a data-theme preserving swap function', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/keep-theme-one'));
		await expect(page.locator('#name'), 'should have content').toHaveText('Keep Theme');
		await page.$eval(':root', (element) => element.setAttribute('data-theme', 'purple'));

		await page.click('#click');
		await expect(page.locator('#name'), 'should have content').toHaveText('Keep 2');

		const attributeValue = await page.$eval(
			':root',
			(element, attributeName) => element.getAttribute(attributeName),
			'data-theme',
		);
		expect(attributeValue).toBe('purple');
	});

	test('it should be easy to define a swap function that preserves a dynamically generated style sheet', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/keep-style-one'));
		await expect(page.locator('#name'), 'should have content').toHaveText('Keep Style');
		await page.evaluate(() => {
			const style = document.createElement('style');
			style.textContent = 'body { background-color: purple; }';
			document.head.insertAdjacentElement('afterbegin', style);
		});

		await page.click('#click');
		await expect(page.locator('#name'), 'should have content').toHaveText('Keep 2');

		const styleElement = await page.$('head > style:nth-child(1)');
		const styleContent = await page.evaluate((style) => style!.innerHTML, styleElement);
		expect(styleContent).toBe('body { background-color: purple; }');
	});

	test('it should be easy to define a swap function that only swaps the main area', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/replace-main-one'));
		await expect(page.locator('#name'), 'should have content').toHaveText('Replace Main Section');

		await page.click('#click');
		// name inside <main> should have changed
		await expect(page.locator('#name'), 'should have content').toHaveText('Keep 2');

		// link outside <main> should still be there
		const link = await page.$('#click');
		expect(link).toBeTruthy();
	});

	test('chaining should execute in the expected order', async ({ page, astro }) => {
		const lines: string[] = [];
		page.on('console', (msg) => {
			msg.text().startsWith('[test]') && lines.push(msg.text().slice('[test]'.length + 1));
		});

		await page.goto(astro.resolveUrl('/chaining'));
		await expect(page.locator('#name'), 'should have content').toHaveText('Chaining');
		await page.click('#click');
		await expect(page.locator('#one'), 'should have content').toHaveText('Page 1');
		expect(lines.join('..')).toBe('5..4..3..2..1..0');
	});

	test('Navigation should be interruptible', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/abort'));
		// implemented in /abort:
		// clicks on slow loading page two
		// after short delay clicks on fast loading page one
		// even after some delay /two should not show up
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
	});

	test('animation get canceled when view transition is interrupted', async ({ page, astro }) => {
		const lines: string[] = [];
		page.on('console', (msg) => {
			msg.text().startsWith('[test]') && lines.push(msg.text());
		});
		await page.goto(astro.resolveUrl('/abort2'));
		// implemented in /abort2:
		// Navigate to self with a 10 second animation
		// shortly after starting that, change your mind and navigate to /one
		// check that animations got canceled
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
		// This test would be more important for a browser without native view transitions
		// as those do not have automatic cancellation of transitions.
		// For simulated view transitions, the last line would be missing
		// as enter and exit animations don't run in parallel.

		let expected = '[test] navigate to "."\n[test] navigate to /one\n[test] cancel astroFade';
		const native = await nativeViewTransition(page);
		if (native) {
			expected += '\n[test] cancel astroFade';
		}
		await page.click('#click-two');
		expect(lines.join('\n')).toBe(expected);
	});

	test('astro-data-rerun reruns known scripts', async ({ page, astro }) => {
		const lines: string[] = [];
		page.on('console', (msg) => {
			msg.text().startsWith('[test]') && lines.push(msg.text().slice('[test]'.length + 1));
		});
		await page.goto(astro.resolveUrl('/page1-with-scripts'));
		await expect(page).toHaveTitle('Page 1');
		await page.click('#link');
		await expect(page).toHaveTitle('Page 2');
		await page.click('#link');
		await expect(page).toHaveTitle('Page 3');
		await page.click('#link');
		await expect(page).toHaveTitle('Page 1');
		expect(lines.join('')).toBe('312233');
	});

	test('initial scripts are not re-executed after partial swap', async ({ page, astro }) => {
		const consoleErrors: string[] = [];
		page.on('console', (msg) => {
			const txt = msg.text();
			txt.startsWith('[test] ') && consoleErrors.push(txt.substring(7));
		});
		await page.goto(astro.resolveUrl('/partial-swap'));
		await page.waitForURL('**/partial-swap');
		await page.click('#link2');
		await page.waitForURL('**/partial-swap?v=2');
		await page.click('#link3');
		await page.waitForURL('**/partial-swap?v=3');
		expect(consoleErrors.join(', '), 'There should only be two executions').toEqual(
			'head script, body script',
		);
	});

	test('page-load event waits for inlined module scripts', async ({ page, astro }) => {
		const lines: string[] = [];
		page.on('console', (msg) => {
			const txt = msg.text();
			txt.startsWith('[test] ') && lines.push(txt.substring(7));
		});

		await page.goto(astro.resolveUrl('/one'));
		await expect(page.locator('#one'), 'should have content').toHaveText('Page 1');
		await page.click('#click-inline-module');
		await page.waitForURL('**/inline-module');
		await page.waitForLoadState('networkidle');
		expect(lines.join(', '), 'should raise page-load after inline module').toBe(
			'inline module, page-load',
		);
	});

	test('page-load event waits for inlined module scripts under a Content-Security-Policy', async ({
		page,
		astro,
	}) => {
		const lines: string[] = [];
		page.on('console', (msg) => {
			const txt = msg.text();
			txt.startsWith('[test] ') && lines.push(txt.substring(7));
		});

		// The policy allows same-origin and inline scripts, but not data: URLs.
		await page.goto(astro.resolveUrl('/csp-one'));
		await page.click('#click-csp-inline-module');
		await page.waitForURL('**/csp-inline-module');
		await page.waitForLoadState('networkidle');
		expect(lines.join(', '), 'should raise page-load after inline module, with no violation').toBe(
			'inline module, page-load',
		);
	});

	test('page-load event waits for inlined module scripts with an import', async ({
		page,
		astro,
		browserName,
	}) => {
		test.skip(
			browserName === 'firefox',
			'Firefox runs a later external module script before an inserted inline module that is still loading an import',
		);
		const lines: string[] = [];
		page.on('console', (msg) => {
			const txt = msg.text();
			txt.startsWith('[test] ') && lines.push(txt.substring(7));
		});

		await page.goto(astro.resolveUrl('/inline-module-start'));
		await page.click('#click-import');
		await page.waitForURL('**/inline-module-import');
		await page.waitForLoadState('networkidle');
		expect(lines.join(', '), 'should raise page-load after inline module').toBe(
			'inline module, page-load',
		);
	});

	test('fallback triggers animation if not skipped', async ({ page, astro }) => {
		await page.addInitScript(() =>
			Object.defineProperty(document, 'startViewTransition', { value: undefined }),
		);
		const lines: string[] = [];
		page.on('console', (msg) => {
			msg.text().startsWith('[test]') && lines.push(msg.text().slice('[test]'.length + 1));
		});
		await page.goto(astro.resolveUrl('/skip'));
		await expect(page).toHaveTitle('Testing');
		await page.click('#a2');
		await expect.poll(() => lines).toContain('data-astro-transition-fallback null');
		expect(lines).toContain('data-astro-transition-fallback old');
		expect(lines).toContain('data-astro-transition-fallback new');
	});

	test('fallback skipTransition() skips transition', async ({ page, astro }) => {
		await page.addInitScript(() =>
			Object.defineProperty(document, 'startViewTransition', { value: undefined }),
		);
		const lines: string[] = [];
		page.on('console', (msg) => {
			msg.text().startsWith('[test]') && lines.push(msg.text().slice('[test]'.length + 1));
		});
		await page.goto(astro.resolveUrl('/skip'));
		await expect(page).toHaveTitle('Testing');
		await page.evaluate(() => {
			document.addEventListener(
				'astro:after-swap',
				() => {
					document.body.dataset.swapped = 'true';
				},
				{ once: true },
			);
		});
		await page.click('#a1');
		await expect(page.locator('body')).toHaveAttribute('data-swapped', 'true');
		expect(lines).toEqual([]);
	});

	test('Inline styles and font preloads persist through head swap', async ({ page, astro }) => {
		// Go to font page 1
		await page.goto(astro.resolveUrl('/font-page-one'));
		let p = page.locator('#font-page-one');
		await expect(p, 'should have content').toHaveText('Font Page 1');

		// Navigate to font page 2 (same inline styles and font preloads)
		await page.click('#click-font-two');
		p = page.locator('#font-page-two');
		await expect(p, 'should have content').toHaveText('Font Page 2');

		// Verify original inline styles and font preloads are still present after navigation
		await expect(page.locator('#style')).toHaveCount(1);
		await expect(page.locator('#preload')).toHaveCount(1);
	});

	test('Vue scoped styles persist through head swap', async ({ page, astro }) => {
		await page.goto(astro.resolveUrl('/island-vue-one'));
		let cnt = page.locator('.counter pre');
		await expect(cnt).toHaveText('AA0');
		await page
			.locator('[data-vite-dev-id*="VueCounter.vue?vue&type=style"]')
			.evaluate((el) => (el.dataset.marker = 'this'), undefined);
		await page.click('#click-two');
		const p = page.locator('#island-two');
		await expect(p).toBeVisible();
		cnt = page.locator('.counter pre');
		await expect(cnt).toHaveText('BB0');
		await expect(
			page.locator('[data-vite-dev-id*="VueCounter.vue?vue&type=style"][data-marker="this"]'),
		).toHaveCount(1);
	});

	test('Vue scoped styles persist through head swap even if they had been removed by navigation', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/one'));
		let p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
		await page.click('#click-vue-scoped-styles');

		let cnt = page.locator('.counter pre');
		await expect(cnt).toHaveText('AA0');
		await page
			.locator('[data-vite-dev-id*="VueCounter.vue?vue&type=style"]')
			.last()
			.evaluate((el) => (el.dataset.marker = 'this'), undefined);
		await page.goBack();
		p = page.locator('#one');
		await expect(p, 'should have content').toHaveText('Page 1');
		await expect(
			page.locator('[data-vite-dev-id*="VueCounter.vue?vue&type=style"][data-marker="this"]'),
		).toHaveCount(0);

		await page.click('#click-vue-scoped-styles');

		cnt = page.locator('.counter pre');
		await expect(cnt).toHaveText('AA0');

		await expect(
			page.locator('[data-vite-dev-id*="VueCounter.vue?vue&type=style"][data-marker="this"]'),
		).toHaveCount(1);
	});

	test('no children get lost if there is a `server:defer` component in the head', async ({
		page,
		astro,
	}) => {
		await page.goto(astro.resolveUrl('/deferred'));
		await expect(page.locator('head link[rel="stylesheet"][href="."]')).toHaveCount(1);
		await expect(page.locator('head link[rel="stylesheet"][href="after"]')).toHaveCount(1);
		await expect(page.locator('head link[rel="stylesheet"][href="before"]')).toHaveCount(1);

		await page.click('#deferred');
		await page.waitForLoadState('networkidle');

		await expect(page.locator('head link[rel="stylesheet"][href="."]')).toHaveCount(1);
		await expect(page.locator('head link[rel="stylesheet"][href="after"]')).toHaveCount(1);
		await expect(page.locator('head link[rel="stylesheet"][href="before"]')).toHaveCount(1);
	});
});
