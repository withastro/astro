import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import { expect, type Page, test } from '@playwright/test';
import { type DevServer, loadFixture } from './test-utils.ts';

// A page `<base href>` pointing to another origin must not redirect Astro's dev scripts
// (Vite client and dev toolbar). See https://github.com/withastro/astro/issues/19043

test.describe('Dev Toolbar with <base href>', () => {
	let devServer: DevServer;
	let resolveUrl: (url: string) => string;

	test.beforeAll(async () => {
		const fixture = await loadFixture(import.meta.url, { root: './fixtures/dev-toolbar/' });
		resolveUrl = fixture.resolveUrl;
		devServer = await fixture.startDevServer();
	});

	test.afterAll(async () => {
		await devServer.stop();
	});

	test('loads the dev toolbar and the Vite client from the dev server', async ({ page }) => {
		const errors = trackErrors(page);
		await page.goto(resolveUrl('/base-href'));

		await expectDevScriptsLoaded(page);
		expect(errors).toEqual([]);
	});

	test('loads the dev toolbar when the dev server is only reachable through a proxy', async ({
		page,
	}) => {
		const target = new URL(resolveUrl('/'));
		const proxy = await startProxy(target);
		try {
			// Make the dev server's own address unreachable from the browser, like with a tunnel,
			// a container port mapping or another device on the network.
			await page.route(`${target.origin}/**`, (route) => route.abort());
			const errors = trackErrors(page);
			await page.goto(new URL('/base-href', proxy.url).href);

			await expectDevScriptsLoaded(page);
			expect(errors).toEqual([]);
		} finally {
			proxy.server.close();
		}
	});
});

test.describe('Dev Toolbar with <base href> and vite.base', () => {
	let devServer: DevServer;
	let resolveUrl: (url: string) => string;

	test.beforeAll(async () => {
		const fixture = await loadFixture(import.meta.url, {
			root: './fixtures/dev-toolbar/',
			vite: { base: '/hello' },
		});
		resolveUrl = fixture.resolveUrl;
		devServer = await fixture.startDevServer();
	});

	test.afterAll(async () => {
		await devServer.stop();
	});

	test('loads the dev toolbar and the Vite client', async ({ page }) => {
		const errors = trackErrors(page);
		await page.goto(resolveUrl('/hello/base-href'));

		await expectDevScriptsLoaded(page, '/hello');
		expect(errors).toEqual([]);
	});
});

function trackErrors(page: Page) {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	page.on('requestfailed', (request) => errors.push(`request failed: ${request.url()}`));
	return errors;
}

async function expectDevScriptsLoaded(page: Page, viteBase = '') {
	await expect(page.locator('astro-dev-toolbar #dev-bar')).toHaveCount(1);
	const resources = await page.evaluate(() =>
		performance.getEntriesByType('resource').map((entry) => entry.name),
	);
	const origin = new URL(page.url()).origin;
	expect(resources).toContain(`${origin}${viteBase}/@vite/client`);
}

/** Minimal reverse proxy (HTTP and WebSocket) in front of the dev server, on another origin. */
async function startProxy(target: URL) {
	const port = Number(target.port);
	// `URL#hostname` keeps the brackets around IPv6 addresses (e.g. `[::1]`), which Node can't resolve
	const hostname = target.hostname.replace(/^\[(.*)\]$/, '$1');
	const server = http.createServer((req, res) => {
		const upstream = http.request(
			{
				host: hostname,
				port,
				path: req.url,
				method: req.method,
				headers: { ...req.headers, host: target.host },
			},
			(upstreamRes) => {
				res.writeHead(upstreamRes.statusCode!, upstreamRes.headers);
				upstreamRes.pipe(res);
			},
		);
		req.pipe(upstream);
	});
	server.on('upgrade', (req, socket, head) => {
		const upstream = net.connect(port, hostname, () => {
			const headers = Object.entries({ ...req.headers, host: target.host })
				.map(([key, value]) => `${key}: ${value}`)
				.join('\r\n');
			upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers}\r\n\r\n`);
			upstream.write(head);
			upstream.pipe(socket);
			socket.pipe(upstream);
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port: proxyPort } = server.address() as AddressInfo;
	return { server, url: new URL(`http://127.0.0.1:${proxyPort}/`) };
}
