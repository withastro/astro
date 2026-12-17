import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import * as cheerio from 'cheerio';
import type { AstroLoggerMessage } from '../dist/core/logger/core.js';
import { AstroLogger } from '../dist/core/logger/core.js';
import testAdapter from './test-adapter.ts';
import { type DevServer, type Fixture, isWindows, loadFixture } from './test-utils.ts';

describe('Solid component build', () => {
	let fixture: Fixture;
	const logs: AstroLoggerMessage[] = [];
	before(async () => {
		const logger = new AstroLogger({
			destination: new Writable({
				objectMode: true,
				write(chunk, _, callback) {
					logs.push(chunk);
					callback();
				},
			}),
			level: 'warn',
		});
		fixture = await loadFixture({
			root: './fixtures/solid-component/',
			outDir: './dist/solid-component-1/',
		});
		await fixture.build({
			// @ts-expect-error: `_logger` is an internal API
			_logger: logger,
		});
	});

	it('does not warn about Astro.request.headers on prerendered pages', () => {
		const headerWarnings = logs.filter((log) =>
			log.message.includes('`Astro.request.headers` is not available on prerendered pages'),
		);
		assert.deepEqual(headerWarnings, []);
	});

	it('Can load a component', async () => {
		const html = await fixture.readFile('/index.html');
		const $ = cheerio.load(html);

		// test 1: Works
		assert.equal($('.hello').length, 1);

		// test 2: Support rendering proxy components
		assert.equal($('#proxy-component').text(), 'Hello world');
	});

	// ssr-client-none.astro
	it('Supports server only components', async () => {
		const html = await fixture.readFile('ssr-client-none/index.html');
		const hydrationScriptCount = countHydrationScripts(html);
		assert.equal(hydrationScriptCount, 0);
		const hydrationEventsCount = countHydrationEvents(html);
		assert.equal(hydrationEventsCount, 0);
	});

	it('Supports lazy server only components', async () => {
		const html = await fixture.readFile('ssr-client-none/index.html');
		const $ = cheerio.load(html);
		// AsyncComponent renders 1 button
		// LazyCounter renders 4 buttons
		// Total is 5 buttons
		assert.equal($('button').length, 5);
	});

	it('Inlines CSS of lazy components into the island markup', async () => {
		// Counter.css is only reachable through the lazy() boundary — the
		// renderer resolves it via the client manifest and must inline it
		// (style tag or stylesheet link) where the island renders, once per page.
		for (const path of ['ssr-client-none/index.html', 'ssr-client-load/index.html']) {
			const html = await fixture.readFile(path);
			const $ = cheerio.load(html);
			let occurrences = 0;
			for (const el of $('style').toArray()) {
				if ($(el).text().includes('.lazy-counter-style')) occurrences++;
			}
			for (const el of $('link[rel="stylesheet"]').toArray()) {
				const href = $(el).attr('href');
				if (!href) continue;
				const css = await fixture.readFile(new URL(href, 'http://example.com/').pathname);
				if (css?.includes('.lazy-counter-style')) occurrences++;
			}
			assert.equal(occurrences, 1, `lazy CSS delivered exactly once in ${path}`);
		}
	});

	// ssr-client-none-throwing.astro
	it('Supports server only components with error boundaries', async () => {
		const html = await fixture.readFile('ssr-client-none-throwing/index.html');
		const hydrationScriptCount = countHydrationScripts(html);
		assert.equal(hydrationScriptCount, 0);
		assert.equal(html.includes('Async error boundary fallback'), true);
		assert.equal(html.includes('Sync error boundary fallback'), true);
		const hydrationEventsCount = countHydrationEvents(html);
		assert.equal(hydrationEventsCount, 0);
	});

	// ssr-client-load.astro
	it('Supports hydrating components', async () => {
		const html = await fixture.readFile('ssr-client-load/index.html');
		const hydrationScriptCount = countHydrationScripts(html);
		assert.equal(hydrationScriptCount, 1);
	});

	it('Supports lazy hydrating components', async () => {
		const html = await fixture.readFile('ssr-client-load/index.html');
		const $ = cheerio.load(html);
		// AsyncComponent renders 1 button, and there are 2 AsyncComponents
		// LazyCounter renders 4 buttons
		// Total is 6 buttons
		assert.equal($('button').length, 6);
	});

	// ssr-client-load-throwing.astro
	it('Supports hydrating components with error boundaries', async () => {
		const html = await fixture.readFile('ssr-client-load-throwing/index.html');
		const hydrationScriptCount = countHydrationScripts(html);
		assert.equal(hydrationScriptCount, 1);
		assert.equal(html.includes('Async error boundary fallback'), true);
		assert.equal(html.includes('Sync error boundary fallback'), true);
		const hydrationEventsCount = countHydrationEvents(html);
		assert.equal(hydrationEventsCount >= 1, true);
	});

	// ssr-client-only.astro
	it('Supports client only components', async () => {
		const html = await fixture.readFile('ssr-client-only/index.html');
		const hydrationScriptCount = countHydrationScripts(html);
		assert.equal(hydrationScriptCount, 0);
	});

	// nested.astro

	it('Injects hydration script before any SolidJS components in the HTML, even if heavily nested', async () => {
		const html = await fixture.readFile('nested/index.html');

		const firstHydrationScriptAt = getFirstHydrationScriptLocation(html);
		assert.equal(typeof firstHydrationScriptAt === 'number' && firstHydrationScriptAt > 0, true);

		const firstHydrationEventAt = getFirstHydrationEventLocation(html);
		assert.equal(typeof firstHydrationEventAt === 'number' && firstHydrationEventAt > 0, true);

		assert.equal(
			firstHydrationScriptAt! < firstHydrationEventAt!,
			true,
			'Position of first hydration event',
		);
	});

	it('Injects hydration script before any SolidJS components in the HTML, even if render order is reversed by delay', async () => {
		const html = await fixture.readFile('deferred/index.html');

		const firstHydrationScriptAt = getFirstHydrationScriptLocation(html);
		assert.equal(typeof firstHydrationScriptAt === 'number' && firstHydrationScriptAt > 0, true);

		const firstHydrationEventAt = getFirstHydrationEventLocation(html);
		assert.equal(typeof firstHydrationEventAt === 'number' && firstHydrationEventAt > 0, true);

		const hydrationScriptCount = countHydrationScripts(html);
		assert.equal(hydrationScriptCount, 1);
		assert.equal(
			firstHydrationScriptAt! < firstHydrationEventAt!,
			true,
			'Position of first hydration event',
		);
	});
});

it('streams the Solid hydration script before deferred islands emit hydration events', async () => {
	const fixture = await loadFixture({
		root: './fixtures/solid-component/',
		outDir: './dist/solid-streaming/',
		adapter: testAdapter(),
		output: 'server',
	});
	await fixture.build();
	const app = await fixture.loadTestAdapterApp(true);
	const response = await app.render(new Request('http://example.com/deferred'));
	assert.equal(response.status, 200);
	const html = await response.text();
	assert.equal(countHydrationScripts(html), 1);
	const script = getFirstHydrationScriptLocation(html);
	const event = getFirstHydrationEventLocation(html);
	assert.ok(script !== undefined && event !== undefined && script < event);
});

describe('Solid component dev', { skip: isWindows }, () => {
	let devServer: DevServer;
	let fixture: Fixture;

	before(async () => {
		fixture = await loadFixture({
			root: './fixtures/solid-component/',
			outDir: './dist/solid-component-2/',
		});
		devServer = await fixture.startDevServer();
	});

	after(async () => {
		await devServer.stop();
	});

	it('Can load a component', async () => {
		const html = await fixture.fetch('/').then((res) => res.text());
		const $ = cheerio.load(html);

		// test 1: Works
		assert.equal($('.hello').length, 1);

		// test 2: Support rendering proxy components
		assert.equal($('#proxy-component').text(), 'Hello world');
	});

	it('scripts proxy correctly', async () => {
		const html = await fixture.fetch('/').then((res) => res.text());
		const $ = cheerio.load(html);

		for (const script of $('script').toArray()) {
			const { src } = script.attribs;
			if (!src) continue;
			assert.equal((await fixture.fetch(src)).status, 200, `404: ${src}`);
		}
	});
});

/**
 * Get a regex that matches hydration scripts.
 *
 * Based on this hydration script:
 * https://github.com/ryansolid/dom-expressions/blob/main/packages/dom-expressions/assets/hydrationScripts.js
 *
 * Which is supposed to be injected in a page with hydrating Solid components
 * essentially one time.
 *
 * We look for the hint "_$HY=".
 *
 * I chose to make this a function to avoid accidentally sharing regex state
 * between tests.
 *
 * NOTE: These scripts have occasionally changed in the past. If the tests
 * start failing after a Solid version change, we may need to find a different
 * way to count the hydration scripts.
 */
const createHydrationScriptRegex = (flags?: string) => new RegExp(/_\$HY=/, flags);

function countHydrationScripts(html: string) {
	// eslint-disable-next-line regexp/prefer-regexp-exec
	return html.match(createHydrationScriptRegex('g'))?.length ?? 0;
}

function getFirstHydrationScriptLocation(html: string) {
	return createHydrationScriptRegex().exec(html)?.index;
}

/**
 * Get a regex that matches hydration events. A hydration event
 * is when data is emitted to help hydrate a component during SSR process.
 *
 * We look for the hint "_$HY.r["
 */
const createHydrationEventRegex = (flags?: string) => new RegExp(/_\$HY.r\[/, flags);

function countHydrationEvents(html: string) {
	// Number of times a component was hydrated during rendering
	// We look for the hint "_$HY.r["

	// eslint-disable-next-line regexp/prefer-regexp-exec
	return html.match(createHydrationEventRegex('g'))?.length ?? 0;
}

function getFirstHydrationEventLocation(html: string) {
	return createHydrationEventRegex().exec(html)?.index;
}
