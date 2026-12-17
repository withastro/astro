import { describe, it } from 'node:test';
import type {
	RehypePlugins,
	RemarkPlugins,
	RemarkRehype,
	Smartypants,
} from '@astrojs/internal-helpers/markdown';
import { expectTypeOf } from 'expect-type';
import type { GoogleFamilyOptions, GoogleiconsFamilyOptions } from 'unifont';
import type { LocalFamilyOptions } from '../../dist/assets/fonts/providers/local.js';
import type { FontFamily, FontProvider } from '../../dist/assets/fonts/types.js';
import { defineConfig, fontProviders } from '../../dist/config/entrypoint.js';
import type { AstroConfig, AstroUserConfig } from '../../dist/types/public/index.js';

function assertType<T>(data: T, cb: (data: NoInfer<T>) => void) {
	cb(data);
}

describe('defineConfig()', () => {
	it('preserves the resolved Markdown plugin and option types', () => {
		type Markdown = AstroConfig['markdown'];
		expectTypeOf<Markdown['remarkPlugins']>().toEqualTypeOf<RemarkPlugins>();
		expectTypeOf<Markdown['rehypePlugins']>().toEqualTypeOf<RehypePlugins>();
		expectTypeOf<Markdown['remarkRehype']>().toEqualTypeOf<RemarkRehype>();
		expectTypeOf<Markdown['smartypants']>().toEqualTypeOf<false | Smartypants | undefined>();
	});

	it('Infers i18n generics correctly', () => {
		assertType(defineConfig({}), (config) => {
			expectTypeOf(config).toEqualTypeOf<AstroUserConfig<never, never, never>>();
			expectTypeOf(config.i18n!.defaultLocale).toEqualTypeOf<string>();
		});

		assertType(
			defineConfig({
				i18n: {
					locales: ['en'],
					defaultLocale: 'en',
				},
			}),
			(config) => {
				expectTypeOf(config).toEqualTypeOf<AstroUserConfig<['en'], never, never>>();
				expectTypeOf(config.i18n!.defaultLocale).toEqualTypeOf<'en'>();
			},
		);

		assertType(
			defineConfig({
				i18n: {
					locales: ['en', 'fr'],
					defaultLocale: 'fr',
				},
			}),
			(config) => {
				expectTypeOf(config).toEqualTypeOf<AstroUserConfig<['en', 'fr'], never, never>>();
				expectTypeOf(config.i18n!.defaultLocale).toEqualTypeOf<'en' | 'fr'>();
			},
		);

		assertType(
			defineConfig({
				i18n: {
					locales: ['en', { path: 'french', codes: ['fr', 'fr-FR'] }],
					defaultLocale: 'en',
				},
			}),
			(config) => {
				expectTypeOf(config).toEqualTypeOf<
					AstroUserConfig<
						['en', { readonly path: 'french'; readonly codes: ['fr', 'fr-FR'] }],
						never,
						never
					>
				>();
				expectTypeOf(config.i18n!.defaultLocale).toEqualTypeOf<'en' | 'french'>();
			},
		);

		assertType(
			defineConfig({
				i18n: {
					locales: [
						{ path: 'en-us', codes: ['en-US'] },
						{ path: 'french', codes: ['fr', 'fr-FR'] },
					],
					defaultLocale: 'en-us',
					fallback: { french: 'en-us' },
					domains: { french: 'https://fr.example.com' },
				},
			}),
			(config) => {
				expectTypeOf(config.i18n!.defaultLocale).toEqualTypeOf<'en-us' | 'french'>();
			},
		);

		defineConfig({
			i18n: {
				locales: [{ path: 'en-us', codes: ['en-US'] }],
				// @ts-expect-error `defaultLocale` must be a locale `path`, not one of its `codes`
				defaultLocale: 'en-US',
			},
		});
	});

	it('Validates CSP hashes', () => {
		defineConfig({
			security: {
				csp: {
					scriptDirective: {
						hashes: ['sha256-xx', 'sha384-xx', 'sha512-xx'],
					},
					styleDirective: {
						hashes: ['sha256-xx', 'sha384-xx', 'sha512-xx'],
					},
				},
			},
		});
	});

	it('Validates CSP resources and hashes with the `kind` option', () => {
		defineConfig({
			security: {
				csp: {
					scriptDirective: {
						// bare strings (back-compat) and kind-scoped objects can be mixed
						resources: ["'self'", { resource: 'https://cdn.example.com', kind: 'element' }],
						hashes: ['sha256-xx', { hash: 'sha384-xx', kind: 'element' }],
						strictDynamic: true,
					},
					styleDirective: {
						resources: [{ resource: "'unsafe-inline'", kind: 'attribute' }],
						hashes: [{ hash: 'sha512-xx', kind: 'default' }],
					},
				},
			},
		});
	});

	it('Allows session config without a driver', () => {
		// Adapters like Cloudflare, Netlify, and Node provide default session drivers,
		// so users should be able to configure session options without specifying a driver
		defineConfig({
			session: {
				ttl: 60 * 60,
			},
		});
	});

	it('Infers font families correctly', () => {
		assertType(defineConfig({}), (config) => {
			expectTypeOf(config).toEqualTypeOf<AstroUserConfig<never, never, never>>();
			expectTypeOf(config.fonts!).toEqualTypeOf<Array<FontFamily>>();
		});

		assertType(
			defineConfig({
				fonts: [
					{
						name: 'A',
						cssVariable: '--font-a',
						provider: fontProviders.local(),
						options: {
							variants: [{ src: [''] }],
						},
					},
					{
						name: 'B',
						cssVariable: '--font-b',
						provider: fontProviders.bunny(),
						options: undefined,
					},
					{
						name: 'C',
						cssVariable: '--font-c',
						provider: fontProviders.google(),
						options: {
							experimental: {
								glyphs: ['a'],
							},
						},
					},
					{
						name: 'D',
						cssVariable: '--font-d',
						provider: fontProviders.googleicons(),
						options: {
							experimental: {
								glyphs: ['a'],
							},
						},
					},
				],
			}),
			(config) => {
				expectTypeOf(config).toEqualTypeOf<
					AstroUserConfig<
						never,
						never,
						[
							FontProvider<LocalFamilyOptions>,
							FontProvider<never>,
							FontProvider<GoogleFamilyOptions | undefined>,
							FontProvider<GoogleiconsFamilyOptions | undefined>,
						]
					>
				>();
			},
		);
	});

	describe('it handles required/optional font provider options', () => {
		defineConfig({
			fonts: [
				{
					name: 'A',
					cssVariable: '--font-a',
					provider: fontProviders.local(),
					options: {
						variants: [{ src: [''] }],
					},
				},
				{
					name: 'B',
					cssVariable: '--font-b',
					provider: {} as FontProvider<never>,
				},
				{
					name: 'C',
					cssVariable: '--font-c',
					provider: {} as FontProvider<never>,
					options: undefined,
				},
				{
					name: 'D',
					cssVariable: '--font-d',
					provider: {} as FontProvider<{ foo?: string } | undefined>,
				},
				{
					name: 'E',
					cssVariable: '--font-e',
					provider: {} as FontProvider<{ foo?: string } | undefined>,
					options: undefined,
				},
				{
					name: 'F',
					cssVariable: '--font-f',
					provider: {} as FontProvider<{ foo?: string } | undefined>,
					options: {
						foo: 'bar',
					},
				},
				// @ts-expect-error options is required
				{
					name: 'G',
					cssVariable: '--font-g',
					provider: {} as FontProvider<{ foo?: string }>,
				},
				{
					name: 'H',
					cssVariable: '--font-h',
					provider: {} as FontProvider<{ foo?: string }>,
					options: {
						foo: 'bar',
					},
				},
			],
		});
	});
});
