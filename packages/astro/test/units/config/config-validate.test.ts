import * as assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { isUnifiedProcessor, type RehypePlugin, type RemarkPlugin } from '@astrojs/markdown-remark';
import * as z from 'zod/v4';
import { fontProviders } from '../../../dist/assets/fonts/providers/index.js';
import { LocalFontProvider } from '../../../dist/assets/fonts/providers/local.js';
import {
	validateConfig as _validateConfig,
	validateConfigRefined,
} from '../../../dist/core/config/validate.js';
import { formatConfigErrorMessage } from '../../../dist/core/messages/runtime.js';
import { envField } from '../../../dist/env/config.js';

async function validateConfig(userConfig: Record<string, unknown>) {
	return _validateConfig(userConfig, process.cwd(), '');
}

describe('Config Validation', () => {
	it('emits config types without optional or transitive Markdown imports', {
		skip: !!process.env.ECOSYSTEM_CI,
	}, async () => {
		const { default: ts } = await import('typescript');
		const unavailable = [
			'@astrojs/markdown-remark',
			'mdast-util-to-hast',
			'remark-rehype',
			'retext-smartypants',
		];
		for (const schema of ['base', 'relative']) {
			const file = new URL(`../../../dist/core/config/schemas/${schema}.d.ts`, import.meta.url);
			const { importedFiles } = ts.preProcessFile(await readFile(file, 'utf8'));
			for (const { fileName } of importedFiles) {
				assert.ok(!unavailable.includes(fileName), `${schema}.d.ts imports ${fileName}`);
			}
		}
	});

	it('empty user config is valid', async () => {
		await assert.doesNotReject(validateConfig({}));
	});

	it('defaults the server island route prefix', async () => {
		const config = await validateConfig({ serverIslands: {} });
		assert.equal(config.serverIslands.routePrefix, '/_server-islands/');
	});

	it('rejects invalid server island route prefixes', async () => {
		for (const routePrefix of [
			'/',
			'/islands',
			'islands/',
			'/app//islands/',
			'/app/../',
			'/app?query/',
		]) {
			await assert.rejects(validateConfig({ serverIslands: { routePrefix } }), z.ZodError);
		}
	});

	it('Zod errors are returned when invalid config is used', async () => {
		const configError = await validateConfig({ site: 42 }).catch((err) => err);
		assert.equal(configError instanceof z.ZodError, true);
	});

	it('A validation error can be formatted correctly', async () => {
		const configError = await validateConfig({ site: 42 }).catch((err) => err);
		assert.equal(configError instanceof z.ZodError, true);
		const formattedError = stripVTControlCharacters(formatConfigErrorMessage(configError));
		assert.equal(
			formattedError,
			`[config] Astro found issue(s) with your configuration:

! site: Expected type "string", received "number"`,
		);
	});

	it('Multiple validation errors can be formatted correctly', async () => {
		const veryBadConfig = {
			integrations: [42],
			build: { format: 'invalid' },
		};
		const configError = await validateConfig(veryBadConfig).catch((err) => err);
		assert.equal(configError instanceof z.ZodError, true);
		const formattedError = stripVTControlCharacters(formatConfigErrorMessage(configError));
		assert.equal(
			formattedError,
			`[config] Astro found issue(s) with your configuration:

! integrations.0: Expected type "object", received "number"

! build.format: Did not match union.
  > Expected type "file" | "directory" | "preserve"
  > Received "invalid"`,
		);
	});

	it('ignores falsey "integration" values', async () => {
		const result = await validateConfig({ integrations: [0, false, null, undefined] });
		assert.deepEqual(result.integrations, []);
	});
	it('normalizes "integration" values', async () => {
		const result = await validateConfig({ integrations: [{ name: '@astrojs/a' }] });
		assert.deepEqual(result.integrations, [{ name: '@astrojs/a', hooks: {} }]);
	});
	it('flattens array "integration" values', async () => {
		const result = await validateConfig({
			integrations: [{ name: '@astrojs/a' }, [{ name: '@astrojs/b' }, { name: '@astrojs/c' }]],
		});
		assert.deepEqual(result.integrations, [
			{ name: '@astrojs/a', hooks: {} },
			{ name: '@astrojs/b', hooks: {} },
			{ name: '@astrojs/c', hooks: {} },
		]);
	});
	it('ignores null or falsy "integration" values', async () => {
		const configError = await validateConfig({
			integrations: [null, undefined, false, '', ``],
		}).catch((err) => err);
		assert.equal(configError instanceof Error, false);
	});
	it('Error when outDir is placed within publicDir', async () => {
		const configError = await validateConfig({ outDir: './public/dist' }).catch((err) => err);
		assert.equal(configError instanceof z.ZodError, true);
		assert.equal(
			configError.issues[0].message,
			'The value of `outDir` must not point to a path within the folder set as `publicDir`, this will cause an infinite loop',
		);
	});

	it('errors with helpful message when output is "hybrid"', async () => {
		const configError = await validateConfig({ output: 'hybrid' }).catch((err) => err);
		assert.equal(configError instanceof z.ZodError, true);
		assert.ok(
			configError.issues[0].message.includes('removed'),
			'Error message should explain that "hybrid" has been removed',
		);
	});

	describe('i18n', async () => {
		it('defaultLocale is not in locales', async () => {
			const configError = await validateConfig({
				i18n: {
					defaultLocale: 'en',
					locales: ['es'],
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				'The default locale `en` is not present in the `i18n.locales` array.',
			);
		});

		it('errors if codes are empty', async () => {
			const configError = await validateConfig({
				i18n: {
					defaultLocale: 'uk',
					locales: [
						'es',
						{
							path: 'something',
							codes: [],
						},
					],
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				`**i18n.locales.1**: Did not match union.
> Expected type \`string | { codes.0: string }\`
> Received \`{ "path": "something", "codes": [] }\``,
			);
		});

		it('errors if the default locale is not in path', async () => {
			const configError = await validateConfig({
				i18n: {
					defaultLocale: 'uk',
					locales: [
						'es',
						{
							path: 'something',
							codes: ['en-UK'],
						},
					],
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				'The default locale `uk` is not present in the `i18n.locales` array.',
			);
		});

		it('errors if a fallback value does not exist', async () => {
			const configError = await validateConfig({
				i18n: {
					defaultLocale: 'en',
					locales: ['es', 'en'],
					fallback: {
						es: 'it',
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				"The locale `it` value in the `i18n.fallback` record doesn't exist in the `i18n.locales` array.",
			);
		});

		it('errors if a fallback key does not exist', async () => {
			const configError = await validateConfig({
				i18n: {
					defaultLocale: 'en',
					locales: ['es', 'en'],
					fallback: {
						it: 'en',
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				"The locale `it` key in the `i18n.fallback` record doesn't exist in the `i18n.locales` array.",
			);
		});

		it('errors if a fallback key contains the default locale', async () => {
			const configError = await validateConfig({
				i18n: {
					defaultLocale: 'en',
					locales: ['es', 'en'],
					fallback: {
						en: 'es',
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				"You can't use the default locale as a key. The default locale can only be used as value.",
			);
		});

		it('errors if `i18n.prefixDefaultLocale` is `false` and `i18n.redirectToDefaultLocale` is `true`', async () => {
			const configError = await validateConfig({
				i18n: {
					defaultLocale: 'en',
					locales: ['es', 'en'],
					routing: {
						prefixDefaultLocale: false,
						redirectToDefaultLocale: true,
					},
				},
			}).catch((err) => err);
			assert.ok(configError instanceof z.ZodError);
			assert.deepEqual(configError.issues[0].path, ['i18n', 'routing', 'redirectToDefaultLocale']);
			assert.match(configError.issues[0].message, /redirects might cause infinite loops/);
		});

		it('errors if a domains key does not exist', async () => {
			const configError = await validateConfig({
				output: 'server',
				site: 'https://www.example.com',
				i18n: {
					defaultLocale: 'en',
					locales: ['es', 'en'],
					domains: {
						lorem: 'https://example.com',
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				"The locale `lorem` key in the `i18n.domains` record doesn't exist in the `i18n.locales` array.",
			);
		});

		it('errors if a domains value is not an URL', async () => {
			const configError = await validateConfig({
				output: 'server',
				site: 'https://www.example.com',
				i18n: {
					defaultLocale: 'en',
					locales: ['es', 'en'],
					domains: {
						en: 'www.example.com',
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				"The domain value must be a valid URL, and it has to start with 'https' or 'http'.",
			);
		});

		it('errors if a domains value is not an URL with incorrect protocol', async () => {
			const configError = await validateConfig({
				output: 'server',
				site: 'https://www.example.com',
				i18n: {
					defaultLocale: 'en',
					locales: ['es', 'en'],
					domains: {
						en: 'tcp://www.example.com',
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				"The domain value must be a valid URL, and it has to start with 'https' or 'http'.",
			);
		});

		it('errors if a domain is a URL with a pathname that is not the home', async () => {
			const configError = await validateConfig({
				output: 'server',
				site: 'https://www.example.com',
				i18n: {
					defaultLocale: 'en',
					locales: ['es', 'en'],
					domains: {
						en: 'https://www.example.com/blog/page/',
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				"The URL `https://www.example.com/blog/page/` must contain only the origin. A subsequent pathname isn't allowed here. Remove `/blog/page/`.",
			);
		});

		it('errors if domains is enabled but site is not provided', async () => {
			const configError = await validateConfig({
				output: 'server',
				i18n: {
					defaultLocale: 'en',
					locales: ['es', 'en'],
					domains: {
						en: 'https://www.example.com/',
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				"The option `site` isn't set. When using the 'domains' strategy for `i18n`, `site` is required to create absolute URLs for locales that aren't mapped to a domain.",
			);
		});

		it('errors if domains is enabled but the `output` is not "server"', async () => {
			const configError = await validateConfig({
				output: 'static',
				i18n: {
					defaultLocale: 'en',
					locales: ['es', 'en'],
					domains: {
						en: 'https://www.example.com/',
					},
				},
				site: 'https://foo.org',
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message,
				'Domain support is only available when `output` is `"server"`.',
			);
		});
	});

	describe('env', () => {
		it('Should allow not providing a schema', async () => {
			await assert.doesNotReject(() =>
				validateConfig({
					env: {
						schema: undefined,
					},
				}),
			);
		});

		it('Should allow schema variables with numbers', async () => {
			await assert.doesNotReject(() =>
				validateConfig({
					env: {
						schema: {
							ABC123: envField.string({ access: 'public', context: 'server' }),
						},
					},
				}),
			);
		});

		it('Should not allow schema variables starting with a number', async () => {
			const configError = await validateConfig({
				env: {
					schema: {
						'123ABC': envField.string({ access: 'public', context: 'server' }),
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			// Zod 4.4.0+ surfaces record key refinement failures as `invalid_key` issues
			// with nested issues containing the actual refinement error message.
			const message = configError.issues[0].message;
			assert.ok(
				message.includes('A valid variable name cannot start with a number') ||
					message.includes('Invalid key in record'),
				`Expected error about invalid key, got: ${message}`,
			);
		});

		it('Should provide a useful error for access/context invalid combinations', async () => {
			const configError = await validateConfig({
				env: {
					schema: {
						// @ts-expect-error we test an invalid combination
						BAR: envField.string({ access: 'secret', context: 'client' }),
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message.includes(
					'**Invalid combination** of "access" and "context" options',
				),
				true,
			);
		});
	});

	describe('fonts', () => {
		it('Should allow empty fonts', async () => {
			await assert.doesNotReject(() =>
				validateConfig({
					fonts: [],
				}),
			);
		});

		it('Should error on invalid css variable', async () => {
			let configError = await validateConfig({
				fonts: [
					{
						name: 'Roboto',
						cssVariable: 'test',
						provider: { name: 'foo', resolveFont: () => undefined },
					},
				],
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message.includes(
					'contains invalid characters for CSS variable generation',
				),
				true,
			);
			assert.equal(configError.issues[0].message.includes('be a valid ident:'), true);

			configError = await validateConfig({
				fonts: [
					{
						name: 'Roboto',
						cssVariable: '-test',
						provider: { name: 'foo', resolveFont: () => undefined },
					},
				],
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message.includes(
					'contains invalid characters for CSS variable generation',
				),
				true,
			);

			configError = await validateConfig({
				fonts: [
					{
						name: 'Roboto',
						cssVariable: '--test ',
						provider: { name: 'foo', resolveFont: () => undefined },
					},
				],
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message.includes(
					'contains invalid characters for CSS variable generation',
				),
				true,
			);

			configError = await validateConfig({
				fonts: [
					{
						name: 'Roboto',
						cssVariable: '--test:x',
						provider: { name: 'foo', resolveFont: () => undefined },
					},
				],
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.equal(
				configError.issues[0].message.includes(
					'contains invalid characters for CSS variable generation',
				),
				true,
			);

			await assert.doesNotReject(() =>
				validateConfig({
					fonts: [
						{
							name: 'Roboto',
							cssVariable: '--test',
							provider: { name: 'foo', resolveFont: () => undefined },
						},
					],
				}),
			);
		});

		it('Should allow empty font fallbacks', async () => {
			await assert.doesNotReject(() =>
				validateConfig({
					fonts: [
						{
							provider: fontProviders.google(),
							name: 'Roboto',
							fallbacks: [],
							cssVariable: '--font-roboto',
						},
					],
				}),
			);
		});

		it('Should allow family options', async () => {
			await assert.doesNotReject(() =>
				validateConfig({
					fonts: [
						{
							provider: fontProviders.google(),
							name: 'Roboto',
							cssVariable: '--font-roboto',
							options: {},
						},
					],
				}),
			);
		});

		it('should preserve FontProvider as a class instance', async () => {
			const config = await validateConfig({
				fonts: [
					{
						provider: fontProviders.local(),
						name: 'Roboto',
						cssVariable: '--font-roboto',
						options: {},
					},
				],
			});
			assert.equal(config.fonts?.[0].provider instanceof LocalFontProvider, true);
		});
	});

	describe('session', () => {
		it('should allow session config without a driver', async () => {
			// Adapters like cloudflare, netlify, and node provide default drivers
			// so users should be able to configure session options without specifying a driver
			const result = await validateConfig({
				session: {
					ttl: 60 * 60, // 1 hour
				},
			});
			assert.notEqual(result.session, false);
			const session = result.session as Exclude<typeof result.session, false>;
			assert.equal(session?.ttl, 60 * 60);
			assert.equal(session?.driver, undefined);
		});
	});

	describe('csp', () => {
		it('should throw an error if incorrect scriptHashes are passed', async () => {
			let configError = await validateConfig({
				security: {
					csp: {
						scriptDirective: {
							hashes: ['fancy-1234567890'],
						},
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
		});

		it('should throw an error if incorrect styleHashes are passed', async () => {
			let configError = await validateConfig({
				security: {
					csp: {
						styleDirective: {
							hashes: ['fancy-1234567890'],
						},
					},
				},
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
		});

		it('should not throw an error for correct hashes', async () => {
			await assert.doesNotReject(async () =>
				validateConfig({
					security: {
						csp: {
							styleDirective: {
								hashes: ['sha256-1234567890'],
							},
						},
					},
				}),
			);
		});

		it('should throw an error when the directives are correct', async () => {
			await assert.doesNotReject(() =>
				validateConfig({
					security: {
						csp: {
							directives: ["img-src 'self'"],
						},
					},
				}),
			);
		});

		it('should provide a helpful error message when script-src or style-src is used in directives', async () => {
			const configError = await validateConfig({
				security: {
					csp: {
						directives: ["script-src 'self'"],
					},
				},
			}).catch((err) => err);

			const formattedError = stripVTControlCharacters(formatConfigErrorMessage(configError));
			assert.equal(
				formattedError,
				`[config] Astro found issue(s) with your configuration:\n\n! security.csp: Did not match union.\n  > Expected type boolean | Directives script-src and style-src (including their -elem/-attr variants) are not allowed in security.csp.directives. Please use security.csp.scriptDirective and security.csp.styleDirective instead, scoping resources/hashes to the more specific directives with the kind option ("element" or "attribute").\n  > Received { "directives": [ "script-src 'self'" ] }`,
			);
		});
	});

	describe('markdown legacy plugins', () => {
		it('preserves legacy markdown.rehypePlugins on the validated config (pre-6.0 mdx compat)', async () => {
			const plugin: RehypePlugin = () => (tree) => tree;
			const result = await validateConfig({
				markdown: { rehypePlugins: [plugin] },
			});
			// Pre-6.0 `@astrojs/mdx` reads `config.markdown.rehypePlugins` directly to feed
			// its own MDX-side processor, so the legacy key must survive validation.
			assert.deepEqual(result.markdown.rehypePlugins, [plugin]);
			const { processor } = result.markdown;
			assert.ok(isUnifiedProcessor(processor));
			assert.deepEqual(processor.options.rehypePlugins, [plugin]);
		});

		it('does not duplicate legacy plugins across repeated validateConfigRefined passes', async () => {
			const remark: RemarkPlugin = () => (tree) => tree;
			const rehype: RehypePlugin = () => (tree) => tree;
			const validated = await validateConfig({
				markdown: { remarkPlugins: [remark], rehypePlugins: [rehype] },
			});
			// The second pass runs after `astro:config:setup`; without the WeakMap guard
			// it would re-fold the same plugins and double them up.
			const again = await validateConfigRefined(validated);
			const { processor } = again.markdown;
			assert.ok(isUnifiedProcessor(processor));
			assert.deepEqual(processor.options.remarkPlugins, [remark]);
			assert.deepEqual(processor.options.rehypePlugins, [rehype]);
		});

		it('folds integration-appended legacy plugins without re-folding the originals', async () => {
			const userPlugin: RehypePlugin = () => (tree) => tree;
			const integrationPlugin: RehypePlugin = () => (tree) => tree;
			const validated = await validateConfig({
				markdown: { rehypePlugins: [userPlugin] },
			});
			// Simulate `mergeConfig` appending an integration-added plugin to the legacy key
			// (Starlight-style `updateConfig({ markdown: { rehypePlugins: [...] } })`).
			validated.markdown.rehypePlugins.push(integrationPlugin);
			const refined = await validateConfigRefined(validated);
			const { processor } = refined.markdown;
			assert.ok(isUnifiedProcessor(processor));
			assert.deepEqual(processor.options.rehypePlugins, [userPlugin, integrationPlugin]);
		});
	});

	describe('devToolbar', () => {
		it('should allow valid placement values', async () => {
			for (const placement of ['bottom-left', 'bottom-center', 'bottom-right']) {
				const result = await validateConfig({
					devToolbar: { placement },
				});
				assert.equal(result.devToolbar.placement, placement);
			}
		});

		it('should allow omitting placement (optional)', async () => {
			const result = await validateConfig({
				devToolbar: { enabled: true },
			});
			assert.equal(result.devToolbar.placement, undefined);
		});

		it('should reject invalid placement values', async () => {
			const configError = await validateConfig({
				devToolbar: { placement: 'top-left' },
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
		});
	});

	describe('routeRules', () => {
		it('rejects negative maxAge', async () => {
			const configError = await validateConfig({
				routeRules: { '/api': { maxAge: -1 } },
			}).catch((err) => err);
			assert.equal(configError instanceof z.ZodError, true);
			assert.ok(
				JSON.stringify(configError.issues).includes('maxAge'),
				'Error should reference maxAge',
			);
		});
	});

	describe('experimental.collectionStorage', () => {
		it('accepts the chunked shorthand', async () => {
			const result = await validateConfig({
				experimental: { collectionStorage: 'chunked' },
			});

			assert.equal(result.experimental.collectionStorage, 'chunked');
		});

		it('accepts a positive integer chunk size', async () => {
			const result = await validateConfig({
				experimental: {
					collectionStorage: { type: 'chunked', chunkSize: 1024 * 1024 },
				},
			});

			assert.deepEqual(result.experimental.collectionStorage, {
				type: 'chunked',
				chunkSize: 1024 * 1024,
			});
		});

		it('rejects invalid chunk sizes', async () => {
			for (const chunkSize of [0, -1, 1.5]) {
				const configError = await validateConfig({
					experimental: {
						collectionStorage: { type: 'chunked', chunkSize },
					},
				}).catch((error) => error);

				assert.equal(configError instanceof z.ZodError, true);
			}
		});
	});

	describe('experimental.collectionStorageDrivers', () => {
		it('is disabled by default', async () => {
			const result = await validateConfig({});

			assert.equal(result.experimental.collectionStorageDrivers, false);
		});
	});
});
