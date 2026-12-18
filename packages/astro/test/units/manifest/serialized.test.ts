import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RouterRegistry } from '@astrojs/vite-plugin-router/_internal/registry.js';
import { SERIALIZED_MANIFEST_RESOLVED_ID } from '@astrojs/vite-plugin-router/_internal/core/constants.js';
import { MIDDLEWARE_MODULE_ID } from '@astrojs/vite-plugin-router/_internal/core/middleware/vite-plugin.js';
import { SERVER_ISLAND_MANIFEST } from '@astrojs/vite-plugin-router/_internal/core/server-islands/vite-plugin-server-islands.js';
import { serializedManifestPlugin } from '@astrojs/vite-plugin-router/_internal/manifest/serialized.js';
import type { ResolvedConfig } from 'vite';
import { toRouterConfig } from '../../../dist/core/router-config.js';
import { vitePluginRouterRegistrations } from '../../../dist/core/router-registrations.js';
import { getManifestHostFields } from '../../../dist/core/router-options.js';
import { createBasicSettings, type AstroSettings } from '../test-utils.ts';

/** Returns the top-level JSON object starting at `offset`, or `undefined` if braces are unbalanced. */
function extractJsonObject(code: string, offset: number): string | undefined {
	if (code[offset] !== '{') return undefined;
	let depth = 0;
	for (let i = offset; i < code.length; i++) {
		if (code[i] === '{') depth++;
		else if (code[i] === '}') depth--;
		if (depth === 0) return code.slice(offset, i + 1);
	}
	return undefined;
}

/**
 * Invoke the plugin's load handler (as it runs in dev mode) and return the
 * parsed SerializedSSRManifest that is embedded in the generated module code.
 */
async function getManifest(settings: AstroSettings) {
	const routerRegistry = new RouterRegistry(() => toRouterConfig(settings));
	routerRegistry.reset({} as ResolvedConfig);
	const registrations: any = vitePluginRouterRegistrations({ settings, logger: undefined as any });
	registrations.configResolved({
		command: 'serve',
		plugins: [{ name: '@astrojs/vite-plugin-router', api: { astroRouter: routerRegistry.api } }],
	});
	const plugin = serializedManifestPlugin({
		command: 'dev',
		sync: false,
		routerRegistry,
		hostFields: () => getManifestHostFields(settings),
		modules: { middleware: MIDDLEWARE_MODULE_ID, serverIslandMappings: SERVER_ISLAND_MANIFEST },
	});
	const load = plugin.load;
	// @ts-expect-error: Property `handler` does not exist on `load`
	const result = await load.handler.call({}, SERIALIZED_MANIFEST_RESOLVED_ID);
	const marker = '_deserializeManifest((';
	const start = result.code.indexOf(marker);
	assert.ok(start !== -1, 'Could not find manifest call in plugin output');
	const json = extractJsonObject(result.code, start + marker.length);
	assert.ok(json, 'Could not extract manifest JSON from plugin output');
	return JSON.parse(json);
}

describe('serializedManifestPlugin - dev mode', () => {
	describe('allowedDomains', () => {
		it('defaults to an empty array when not configured', async () => {
			const settings = await createBasicSettings({});
			const manifest = await getManifest(settings);
			assert.deepEqual(manifest.allowedDomains, []);
		});

		it('is an empty array when configured as []', async () => {
			const settings = await createBasicSettings({
				security: { allowedDomains: [] },
			});
			const manifest = await getManifest(settings);
			assert.deepEqual(manifest.allowedDomains, []);
		});

		it('preserves a single hostname pattern', async () => {
			const pattern = [{ hostname: 'example.com' }];
			const settings = await createBasicSettings({
				security: { allowedDomains: pattern },
			});
			const manifest = await getManifest(settings);
			assert.deepEqual(manifest.allowedDomains, pattern);
		});

		it('preserves multiple patterns with protocol and port', async () => {
			const patterns = [
				{ hostname: '*.example.com', protocol: 'https' },
				{ hostname: 'cdn.example.com', port: '443' },
			];
			const settings = await createBasicSettings({
				security: { allowedDomains: patterns },
			});
			const manifest = await getManifest(settings);
			assert.deepEqual(manifest.allowedDomains, patterns);
		});
	});

	describe('checkOrigin', () => {
		it('is false by default', async () => {
			const settings = await createBasicSettings({});
			const manifest = await getManifest(settings);
			assert.equal(manifest.checkOrigin, false);
		});

		it('is false when checkOrigin=true but buildOutput is not server', async () => {
			const settings = await createBasicSettings({
				security: { checkOrigin: true },
			});
			settings.buildOutput = 'static';
			const manifest = await getManifest(settings);
			assert.equal(manifest.checkOrigin, false);
		});

		it('is true when checkOrigin=true and buildOutput is server', async () => {
			const settings = await createBasicSettings({
				security: { checkOrigin: true },
			});
			settings.buildOutput = 'server';
			const manifest = await getManifest(settings);
			assert.equal(manifest.checkOrigin, true);
		});
	});

	describe('actionBodySizeLimit', () => {
		it('defaults to 1 MB when not configured', async () => {
			const settings = await createBasicSettings({});
			const manifest = await getManifest(settings);
			assert.equal(manifest.actionBodySizeLimit, 1024 * 1024);
		});

		it('uses the configured value', async () => {
			const settings = await createBasicSettings({
				security: { actionBodySizeLimit: 2097152 },
			});
			const manifest = await getManifest(settings);
			assert.equal(manifest.actionBodySizeLimit, 2097152);
		});
	});

	describe('serverIslandBodySizeLimit', () => {
		it('defaults to 1 MB when not configured', async () => {
			const settings = await createBasicSettings({});
			const manifest = await getManifest(settings);
			assert.equal(manifest.serverIslandBodySizeLimit, 1024 * 1024);
		});

		it('uses the configured value', async () => {
			const settings = await createBasicSettings({
				security: { serverIslandBodySizeLimit: 512 },
			});
			const manifest = await getManifest(settings);
			assert.equal(manifest.serverIslandBodySizeLimit, 512);
		});
	});

	describe('serverLike', () => {
		it('is true when buildOutput is server', async () => {
			const settings = await createBasicSettings({});
			settings.buildOutput = 'server';
			const manifest = await getManifest(settings);
			assert.equal(manifest.serverLike, true);
		});

		it('is false when buildOutput is static', async () => {
			const settings = await createBasicSettings({});
			settings.buildOutput = 'static';
			const manifest = await getManifest(settings);
			assert.equal(manifest.serverLike, false);
		});

		it('is false when buildOutput is undefined', async () => {
			const settings = await createBasicSettings({});
			settings.buildOutput = undefined;
			const manifest = await getManifest(settings);
			assert.equal(manifest.serverLike, false);
		});
	});

	describe('trailingSlash', () => {
		for (const value of ['always', 'never', 'ignore'] as const) {
			it(`preserves trailingSlash="${value}"`, async () => {
				const settings = await createBasicSettings({ trailingSlash: value });
				const manifest = await getManifest(settings);
				assert.equal(manifest.trailingSlash, value);
			});
		}
	});

	describe('base', () => {
		it('preserves base="/"', async () => {
			const settings = await createBasicSettings({ base: '/' });
			const manifest = await getManifest(settings);
			assert.equal(manifest.base, '/');
		});

		it('preserves base="/subpath/"', async () => {
			const settings = await createBasicSettings({ base: '/subpath/' });
			const manifest = await getManifest(settings);
			assert.equal(manifest.base, '/subpath/');
		});
	});

	describe('compressHTML', () => {
		it("is 'jsx' by default", async () => {
			const settings = await createBasicSettings({});
			const manifest = await getManifest(settings);
			assert.equal(manifest.compressHTML, 'jsx');
		});

		it('is false when explicitly disabled', async () => {
			const settings = await createBasicSettings({ compressHTML: false });
			const manifest = await getManifest(settings);
			assert.equal(manifest.compressHTML, false);
		});
	});

	describe('i18n', () => {
		it('is undefined when not configured', async () => {
			const settings = await createBasicSettings({});
			const manifest = await getManifest(settings);
			assert.equal(manifest.i18n, undefined);
		});

		it('includes expected fields when configured', async () => {
			const settings = await createBasicSettings({
				i18n: {
					defaultLocale: 'en',
					locales: ['en', 'fr'],
					fallback: { fr: 'en' },
				},
			});
			const manifest = await getManifest(settings);
			assert.ok(manifest.i18n, 'i18n should be defined');
			assert.equal(manifest.i18n.defaultLocale, 'en');
			assert.deepEqual(manifest.i18n.locales, ['en', 'fr']);
			assert.deepEqual(manifest.i18n.fallback, { fr: 'en' });
			assert.ok('strategy' in manifest.i18n, 'strategy should be present');
			assert.ok('fallbackType' in manifest.i18n, 'fallbackType should be present');
			assert.ok('domainLookupTable' in manifest.i18n, 'domainLookupTable should be present');
		});
	});

	describe('key', () => {
		it('embeds a non-empty encoded key string', async () => {
			const settings = await createBasicSettings({});
			const manifest = await getManifest(settings);
			assert.ok(typeof manifest.key === 'string' && manifest.key.length > 0);
		});
	});

	describe('directory paths', () => {
		it('serializes directory URLs to strings', async () => {
			const settings = await createBasicSettings({});
			const manifest = await getManifest(settings);
			assert.equal(typeof manifest.rootDir, 'string');
			assert.equal(typeof manifest.srcDir, 'string');
			assert.equal(typeof manifest.outDir, 'string');
			assert.equal(typeof manifest.cacheDir, 'string');
			assert.equal(typeof manifest.publicDir, 'string');
			assert.equal(typeof manifest.buildClientDir, 'string');
			assert.equal(typeof manifest.buildServerDir, 'string');
		});
	});
});

describe('extractJsonObject', () => {
	it('extracts a flat object', () => {
		const code = 'foo({"a":1})';
		assert.equal(extractJsonObject(code, 4), '{"a":1}');
	});

	it('extracts a nested object', () => {
		const code = 'x({"a":{"b":2},"c":3}), other)';
		assert.equal(extractJsonObject(code, 2), '{"a":{"b":2},"c":3}');
	});

	it('returns undefined when offset is not at {', () => {
		assert.equal(extractJsonObject('foo', 0), undefined);
	});

	it('returns undefined for unbalanced braces', () => {
		assert.equal(extractJsonObject('{"a":1', 0), undefined);
	});

	it('handles empty object', () => {
		assert.equal(extractJsonObject('{}', 0), '{}');
	});

	it('stops at the correct closing brace with trailing content', () => {
		const code = 'call({"k":"v"}), import.meta.url)';
		const json = extractJsonObject(code, 5);
		assert.equal(json, '{"k":"v"}');
		assert.deepEqual(JSON.parse(json!), { k: 'v' });
	});
});

describe('serializedManifestPlugin - virtual:astro:routes import', () => {
	async function loadCode(command: 'dev' | 'build') {
		const settings = await createBasicSettings({});
		const routerRegistry = new RouterRegistry(() => toRouterConfig(settings));
		routerRegistry.reset({} as ResolvedConfig);
		const plugin = serializedManifestPlugin({
			command,
			sync: false,
			routerRegistry,
			hostFields: () => getManifestHostFields(settings),
			modules: { middleware: MIDDLEWARE_MODULE_ID, serverIslandMappings: SERVER_ISLAND_MANIFEST },
		});
		// @ts-expect-error: Property `handler` does not exist on `load`
		const result = await plugin.load.handler.call({}, SERIALIZED_MANIFEST_RESOLVED_ID);
		return result.code as string;
	}

	it('imports the live route list in dev', async () => {
		const code = await loadCode('dev');
		assert.match(code, /import \{ routes \} from 'virtual:astro:routes';/);
		assert.match(code, /const manifestRoutes = routes;/);
	});

	it('does not import virtual:astro:routes in build', async () => {
		const code = await loadCode('build');
		assert.doesNotMatch(code, /from 'virtual:astro:routes'/);
		assert.match(code, /const manifestRoutes = _manifest\.routes;/);
	});
});
