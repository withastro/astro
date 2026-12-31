import type { OutgoingHttpHeaders } from 'node:http';
import type { RemotePattern } from '@astrojs/internal-helpers/remote';
import type {
	RehypePlugins,
	RemarkPlugins,
	RemarkRehype,
	ShikiConfig,
	Smartypants,
	SyntaxHighlightConfigType,
} from '@astrojs/internal-helpers/markdown';
import type { MarkdownProcessor } from '../../markdown/index.js';
import type { UserConfig as OriginalViteUserConfig, SSROptions as ViteSSROptions } from 'vite';
import type { FontFamily, FontProvider } from '../../assets/fonts/types.js';
import type { ImageFit, ImageLayout } from '../../assets/types.js';
import type { AssetsPrefix } from '../../core/app/types.js';
import type { CacheProviderConfig, RouteRules } from '../../core/cache/types.js';
import type { AstroConfigType } from '../../core/config/schemas/index.js';
import type { REDIRECT_STATUS_CODES } from '../../core/constants.js';
import type {
	CspAlgorithm,
	CspDirective,
	CspHash,
	CspHashEntry,
	CspKind,
	CspResourceEntry,
} from '../../core/csp/config.js';
import type { AstroLogger, AstroLoggerLevel } from '../../core/logger/core.js';
import type {
	SessionConfig,
	SessionDriverConfig,
	SessionDriverName,
} from '../../core/session/types.js';
import type { EnvSchema } from '../../env/schema.js';
import type { AstroIntegration } from './integrations.js';
import type { SvgOptimizer } from '../../assets/svg/types.js';
import type { LoggerHandlerConfig } from '../../core/logger/config.js';

export type Locales = (string | { codes: [string, ...string[]]; path: string })[];

export type { FontProvider };

export type { CspAlgorithm, CspHash, CspKind, CspResourceEntry, CspHashEntry };

export type { RemotePattern };

export type { SvgOptimizer };

export type CspStyleDirective = { hashes?: CspHashEntry[]; resources?: CspResourceEntry[] };
export type CspScriptDirective = {
	hashes?: CspHashEntry[];
	resources?: CspResourceEntry[];
	strictDynamic?: boolean;
};

type NormalizeLocales<T extends Locales> = {
	[K in keyof T]: T[K] extends string ? T[K] : T[K] extends { path: string } ? T[K]['path'] : never;
}[number];

export interface ImageServiceConfig<T extends Record<string, any> = Record<string, any>> {
	entrypoint: 'astro/assets/services/sharp' | (string & {});
	config?: T;
}

/** Image services for prerendered pages (`build`) and on-demand pages (`runtime`). */
export interface ImageServiceTargets {
	build: ImageServiceConfig;
	runtime: ImageServiceConfig;
}

export type RuntimeMode = 'development' | 'production';

export type ValidRedirectStatus = (typeof REDIRECT_STATUS_CODES)[number];

export type RedirectConfig =
	| string
	| {
			status: ValidRedirectStatus;
			destination: string;
	  };

export type ServerConfig = {
	/**
	 * @name server.host
	 * @type {string | boolean}
	 * @default `false`
	 * @version 0.24.0
	 * @description
	 * Set which network IP addresses the dev server should listen on (i.e. 	non-localhost IPs).
	 * - `false` - do not expose on a network IP address
	 * - `true` - listen on all addresses, including LAN and public addresses
	 * - `[custom-address]` - expose on a network IP address at `[custom-address]`
	 */
	host?: string | boolean;

	/**
	 * @name server.port
	 * @type {number}
	 * @default `4321`
	 * @description
	 * Set which port the dev server should listen on.
	 *
	 * If the given port is already in use, Astro will automatically try the next available port.
	 */
	port?: number;

	/**
	 * @name server.allowedHosts
	 * @type {string[] | true}
	 * @default `[]`
	 * @version 5.4.0
	 * @description
	 *
	 * A list of hostnames that Astro is allowed to respond to. When the value is set to `true`, any
	 * hostname is allowed.
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   server: {
	 *     allowedHosts: ['staging.example.com', 'qa.example.com']
	 *   }
	 * });
	 * ```
	 */
	allowedHosts?: string[] | true;

	/**
	 * @name server.headers
	 * @typeraw {OutgoingHttpHeaders}
	 * @default `{}`
	 * @version 1.7.0
	 * @description
	 * Set custom HTTP response headers to be sent in `astro dev` and `astro preview`.
	 */
	headers?: OutgoingHttpHeaders;

	/**
	 * @name server.open
	 * @type {string | boolean}
	 * @default `false`
	 * @version 4.1.0
	 * @description
	 * Controls whether the dev server should open in your browser window on startup.
	 *
	 * Pass a full URL string (e.g. "http://example.com") or a pathname (e.g. "/about") to specify the URL to open.
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   server: { open: "/about" }
	 * });
	 * ```
	 */
	open?: string | boolean;
};

export interface ViteUserConfig extends OriginalViteUserConfig {
	ssr?: ViteSSROptions;
}

// NOTE(fks): We choose to keep our hand-generated AstroUserConfig interface so that
// we can add JSDoc-style documentation and link to the definition file in our repo.
// However, Zod comes with the ability to auto-generate AstroConfig from the schema
// above. If we ever get to the point where we no longer need the dedicated type,
// consider replacing it with the following lines:
// export interface AstroUserConfig extends z.input<typeof AstroConfigSchema> {
// }

/**
 * Astro User Config
 * Docs: https://docs.astro.build/reference/configuration-reference/
 *
 * Generics do not follow semver and may change at any time.
 */
export interface AstroUserConfig<
	TLocales extends Locales = never,
	TDriver extends SessionDriverName | SessionDriverConfig | undefined = never,
	TFontProviders extends Array<FontProvider> = never,
> {
	/**
	 * @docs
	 * @kind heading
	 * @name Top-level options
	 */

	/**
	 * @docs
	 * @name site
	 * @type {string}
	 * @description
	 * Your final, deployed URL. Astro uses this full URL to generate your sitemap and canonical URLs in your final build. It is strongly recommended that you set this configuration to get the most out of Astro.
	 *
	 * The following example sets the URL of your deployed site:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   site: 'https://www.my-site.dev'
	 * });
	 * ```
	 */
	site?: string;

	/**
	 * @docs
	 * @name base
	 * @type {string}
	 * @default `'/'`
	 * @description
	 * Sets the base path to deploy to. Astro will use this path as the root for your pages and assets both in development and in production build.
	 *
	 * The following example uses `/docs` as the base path:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   base: '/docs'
	 * });
	 * ```
	 *
	 * When using this option, all of your static asset imports and URLs should add the base as a prefix. You can access this value via `import.meta.env.BASE_URL`.
	 *
	 * The value of `import.meta.env.BASE_URL` will be determined by your `trailingSlash` config, no matter what value you have set for `base`.
	 *
	 * A trailing slash is always included if `trailingSlash: "always"` is set. If `trailingSlash: "never"` is set, `BASE_URL` will not include a trailing slash, even if `base` includes one.
	 *
	 * Additionally, Astro will internally manipulate the configured value of `config.base` before making it available to integrations. The value of `config.base` as read by integrations will also be determined by your `trailingSlash` configuration in the same way.
	 *
	 * The following example produces `/docs` for both `import.meta.env.BASE_URL` and `config.base` when processed:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   base: '/docs/',
	 *   trailingSlash: "never"
	 * });
	 * ```
	 *
	 * The following example produces `/docs/` for both `import.meta.env.BASE_URL` and `config.base` when processed:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   base: '/docs',
	 *   trailingSlash: "always"
	 * });
	 * ```
	 */
	base?: string;

	/**
	 * @docs
	 * @name trailingSlash
	 * @type {('always' | 'never' | 'ignore')}
	 * @default `'ignore'`
	 * @see build.format
	 * @description
	 * Sets the route matching behavior for trailing slashes in the dev server and on-demand rendered pages. Choose from the following options:
	 *   - `'ignore'` - Match URLs regardless of whether a trailing "/" exists. Requests for "/about" and "/about/" will both match the same route.
	 *   - `'always'` - Only match URLs that include a trailing slash (e.g. "/about/"). In production, requests for on-demand rendered URLs without a trailing slash will be redirected to the correct URL for your convenience. However, in development, they will display a warning page reminding you that you have `always` configured.
	 *   - `'never'` - Only match URLs that do not include a trailing slash (e.g. "/about"). In production, requests for on-demand rendered URLs with a trailing slash will be redirected to the correct URL for your convenience. However, in development, they will display a warning page reminding you that you have `never` configured.
	 *
	 * When redirects occur in production for GET requests, the redirect will be a 301 (permanent) redirect. For all other request methods, it will be a 308 (permanent, and preserve the request method) redirect.
	 *
	 * Trailing slashes on prerendered pages are handled by the hosting platform, and may not respect your chosen configuration.
	 * See your hosting platform's documentation for more information. You cannot use Astro [redirects](https://docs.astro.build/en/reference/configuration-reference/#redirects) for this use case at this point.
	 *
	 * The following example requires a trailing slash during development:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   trailingSlash: 'always'
	 * });
	 * ```
	 */
	trailingSlash?: 'always' | 'never' | 'ignore';

	/**
	 * @docs
	 * @name redirects
	 * @type {Record<string, RedirectConfig>}
	 * @default `{}`
	 * @version 2.9.0
	 * @description
	 * Specifies a mapping of redirects where the key is the route to match
	 * and the value is the path to redirect to.
	 *
	 * You can redirect both static and dynamic routes, but only to the same kind of route.
	 * For example, you cannot have a `'/article': '/blog/[...slug]'` redirect.
	 *
	 * The following example redirects routes to internal and external destinations:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   redirects: {
	 *    '/old': '/new',
	 *    '/blog/[...slug]': '/articles/[...slug]',
	 *    '/about': 'https://example.com/about',
	 *    '/news': {
	 *      status: 302,
	 *      destination: 'https://example.com/news'
	 *    },
	 *    // '/product1/', '/product1' // Note, this is not supported
	 *   }
	 * });
	 * ```
	 *
	 * For statically-generated sites with no adapter installed, this will produce a client redirect using a [`<meta http-equiv="refresh">` tag](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta#http-equiv) and does not support status codes.
	 *
	 * When redirects are rendered on demand or handled by your adapter, status codes are supported. Astro will serve redirected GET requests with a status of `301` and use a status of `308` for any other request method.
	 *
	 * You can customize the [redirection status code](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status#redirection_messages) using an object in the redirect config:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   redirects: {
	 *     '/other': {
	 *       status: 302,
	 *       destination: '/place',
	 *     },
	 *   }
	 * });
	 * ```
	 */
	redirects?: Record<string, RedirectConfig>;

	/**
	 * @docs
	 * @name output
	 * @type {('static' | 'server')}
	 * @default `'static'`
	 * @see adapter
	 * @description
	 * Specifies the output target for builds.
	 *
	 * - `'static'` - Prerender all your pages by default, outputting a completely static site if none of your pages [opt out of prerendering](https://docs.astro.build/en/reference/routing-reference/#prerender).
	 * - `'server'` - Render all your pages on demand by default, outputting a server-rendered site (SSR) unless some of your pages opt in to prerendering.
	 *
	 * The following example enables prerendering for all pages by default:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   output: 'static'
	 * });
	 * ```
	 */
	output?: 'static' | 'server';

	/**
	 * @docs
	 * @name adapter
	 * @typeraw {AstroIntegration}
	 * @see output
	 * @description
	 * Prepares your project for deployment to a server, serverless, or edge host. Import one of our first-party adapters ([Cloudflare](https://docs.astro.build/en/guides/integrations-guide/cloudflare/), [Netlify](https://docs.astro.build/en/guides/integrations-guide/netlify/), [Node.js](https://docs.astro.build/en/guides/integrations-guide/node/), [Vercel](https://docs.astro.build/en/guides/integrations-guide/vercel/)) or explore [community adapters](https://astro.build/integrations/?search=&categories%5B%5D=adapters) to enable on-demand rendering in your Astro project.
	 *
	 * See our [on-demand rendering guide](https://docs.astro.build/en/guides/on-demand-rendering/) for more on Astro's server rendering options.
	 *
	 * The following example builds your project for Netlify serverless deployment:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 * import netlify from '@astrojs/netlify';
	 *
	 * export default defineConfig({
	 *   adapter: netlify(),
	 * });
	 * ```
	 */
	adapter?: AstroIntegration;

	/**
	 * @docs
	 * @name integrations
	 * @typeraw {AstroIntegration[]}
	 * @default `[]`
	 * @description
	 * Extends Astro with custom integrations. Integrations add framework support (e.g. Solid), new features (e.g. sitemaps), and new libraries (e.g. Partytown).
	 *
	 * Read our [integrations guide](https://docs.astro.build/en/guides/integrations/) for help getting started with Astro integrations.
	 *
	 * The following example adds React and MDX support to Astro:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 * import react from '@astrojs/react';
	 * import mdx from '@astrojs/mdx';
	 *
	 * export default defineConfig({
	 *   integrations: [react(), mdx()]
	 * });
	 * ```
	 */
	integrations?: Array<
		AstroIntegration | (AstroIntegration | false | undefined | null)[] | false | undefined | null
	>;

	/**
	 * @docs
	 * @name root
	 * @cli --root
	 * @type {string}
	 * @default `"."` (current working directory)
	 * @summary Set the project root. The project root is the directory where your Astro project (and all `src`, `public` and `package.json` files) live.
	 * @description
	 * Sets the directory of your project. Provide this option only if you run the `astro` CLI commands in a directory other than the project root directory. Usually, you provide this option via the CLI instead of the Astro config file, since Astro needs to know your project root before it can locate your config file.
	 *
	 * If you provide a relative path (e.g. `./my-project`), Astro will resolve it against your current working directory.
	 *
	 * The following example sets the root directory in the Astro config file:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   root: './my-project-directory'
	 * });
	 * ```
	 *
	 * The following example sets the root directory using the CLI:
	 *
	 * ```bash
	 * astro build --root ./my-project-directory
	 * ```
	 */
	root?: string;

	/**
	 * @docs
	 * @name srcDir
	 * @type {string}
	 * @default `"./src"`
	 * @description
	 * Sets the directory that Astro reads your site from.
	 *
	 * The value can be either an absolute file system path or a path relative to the project root.
	 *
	 * The following example sets the source directory to `./www`:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   srcDir: './www'
	 * });
	 * ```
	 */
	srcDir?: string;

	/**
	 * @docs
	 * @name publicDir
	 * @type {string}
	 * @default `"./public"`
	 * @description
	 * Sets the directory for your static assets. Files in this directory are served at `/` during dev and copied to your build directory during build. These files are always served or copied as-is, without transform or bundling.
	 *
	 * The value can be either an absolute file system path or a path relative to the project root.
	 *
	 * The following example sets a custom public directory using a relative path:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   publicDir: './my-custom-publicDir-directory'
	 * });
	 * ```
	 */
	publicDir?: string;

	/**
	 * @docs
	 * @name outDir
	 * @type {string}
	 * @default `"./dist"`
	 * @see build.server
	 * @description
	 * Sets the directory that `astro build` writes your final build to.
	 *
	 * The value can be either an absolute file system path or a path relative to the project root.
	 *
	 * The following example sets a custom build output directory using a relative path:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   outDir: './my-custom-build-directory'
	 * });
	 * ```
	 */
	outDir?: string;

	/**
	 * @docs
	 * @name cacheDir
	 * @type {string}
	 * @default `"./node_modules/.astro"`
	 * @version 2.4.0
	 * @description
	 * Sets the directory for caching build artifacts. Files in this directory will be used in subsequent builds to speed up the build time.
	 *
	 * The value can be either an absolute file system path or a path relative to the project root.
	 *
	 * The following example sets a custom cache directory using a relative path:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   cacheDir: './my-custom-cache-directory'
	 * });
	 * ```
	 */
	cacheDir?: string;

	/**
	 * @docs
	 * @name fetchFile
	 * @type {string | null}
	 * @default `'fetch'`
	 * @version 7.0.0
	 * @description
	 * Sets the filename, without extension, of the [advanced routing](https://docs.astro.build/en/guides/routing/#advanced-routing) entrypoint. This file allows you to compose Astro's request pipeline using the Web Fetch standard or your own Hono middleware.
	 *
	 * By default, Astro looks for a `fetch` file (`.ts`, `.js`, `.mjs`, or `.mts`) in the [configured `srcDir`](https://docs.astro.build/en/reference/configuration-reference/#srcdir) (e.g. `src/fetch.ts`). If you already have such a file in use for other purposes, define a different filename or set the value to `null` to disable the entrypoint.
	 *
	 * The following example uses a `handler` file as the fetch entrypoint:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   fetchFile: 'handler',
	 * });
	 * ```
	 */
	fetchFile?: string | null;

	/**
	 * @docs
	 * @name compressHTML
	 * @type {boolean | "jsx"}
	 * @default `'jsx'`
	 * @version 2.5.0
	 * @description
	 * Controls how Astro handles whitespace in your HTML. This affects both development mode and the final build output.
	 *
	 * Since v7.0,  Astro applies by default the JSX whitespace rules used by frameworks like React. This removes whitespace and line breaks around elements, collapses multi-line text onto a single line, and preserves whitespace within a single line (e.g. a space between two inline elements). To keep a space that would otherwise be removed, include it explicitly in the source through constructs such as `{" "}`.
	 *
	 * Setting this option to `true` instead removes whitespace, including line breaks, in a lossless manner from `.astro` components. Some whitespace may be preserved as needed to maintain the visual rendering of your HTML.
	 *
	 * Setting this option to `false` disables HTML compression and preserves all whitespace.
	 *
	 * The following example keeps HTML compression enabled:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   compressHTML: true
	 * });
	 * ```
	 */
	compressHTML?: boolean | 'jsx';

	/**
	 * @docs
	 * @name scopedStyleStrategy
	 * @type {('where' | 'class' | 'attribute')}
	 * @default `'attribute'`
	 * @version 2.4
	 * @description
	 * Specifies the strategy used for scoping styles within Astro components. Choose from:
	 *   - `'where'` - Use `:where` selectors, causing no specificity increase.
	 *   - `'class'` - Use class-based selectors, causing a +1 specificity increase.
	 *   - `'attribute'` - Use `data-` attributes, causing a +1 specificity increase.
	 *
	 * Using `'class'` is helpful when you want to ensure that element selectors within an Astro component override global style defaults (e.g. from a global stylesheet).
	 *
	 * Using `'where'` gives you more control over specificity, but requires that you use higher-specificity selectors, layers, and other tools to control which selectors are applied.
	 *
	 * Using `'attribute'` is useful when you are manipulating the `class` attribute of elements and need to avoid conflicts between your own styling logic and Astro's application of styles.
	 */
	scopedStyleStrategy?: 'where' | 'class' | 'attribute';

	/**
	 * @docs
	 * @name routeRules
	 * @type {Record<string, RouteRule>}
	 * @version 7.0.0
	 * @description
	 * Specifies route patterns mapped to cache rules. This uses the same `[param]` and `[...rest]` syntax as [file-based routing](https://docs.astro.build/en/guides/routing/#route-priority-order). Use a `[...rest]` parameter to match a group of routes.
	 *
	 * The following example enables caching and defines route rules for API and product routes:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig, memoryCache } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   cache: { provider: memoryCache() },
	 *   routeRules: {
	 *     '/api/[...path]': { swr: 600 },
	 *     '/products/[...slug]': { maxAge: 3600, tags: ['products'] },
	 *   },
	 * });
	 * ```
	 */
	routeRules?: RouteRules;

	/**
	 * @docs
	 * @name prerenderConflictBehavior
	 * @type {'error' | 'warn' | 'ignore'}
	 * @default `'warn'`
	 * @version 6.0
	 * @description
	 * Determines the default behavior when two routes generate the same prerendered URL:
	 * - `error`: fail the build and display an error, forcing you to resolve the conflict
	 * - `warn` (default): log a warning when conflicts occur, but build using the highest-priority route
	 * - `ignore`: silently build using the highest-priority route when conflicts occur
	 *
	 * The following example causes the build to fail when two routes generate the same URL:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   prerenderConflictBehavior: 'error'
	 * });
	 * ```
	 */
	prerenderConflictBehavior?: 'error' | 'warn' | 'ignore';

	/**
	 * @docs
	 * @name vite
	 * @typeraw {ViteUserConfig}
	 * @default `{}`
	 * @description
	 * Passes additional configuration options to Vite. This is useful when Astro doesn't support some advanced configuration that you may need.
	 *
	 * View the full `vite` configuration object documentation on [vite.dev](https://vite.dev/config/).
	 *
	 * The following example forces a broken package to skip SSR processing:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   vite: {
	 *     ssr: {
	 *       external: ['broken-npm-package'],
	 *     }
	 *   }
	 * });
	 * ```
	 *
	 * The following example adds custom Vite plugins directly to your Astro project:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 * import myPlugin from 'my-custom-vite-plugin';
	 *
	 * export default defineConfig({
	 *   vite: {
	 *     plugins: [myPlugin()],
	 *   }
	 * });
	 * ```
	 */
	vite?: ViteUserConfig;

	/**
	 * @docs
	 * @kind heading
	 * @name Build options
	 */
	build?: {
		/**
		 * @docs
		 * @name build.format
		 * @typeraw {'file' | 'directory' | 'preserve'}
		 * @default `'directory'`
		 * @description
		 * Controls the output file format of each page. This value may be set by an adapter for you.
		 *   - `'file'`: Astro will generate an HTML file named for each page route. (e.g. `src/pages/about.astro` and `src/pages/about/index.astro` both build the file `/about.html`)
		 *   - `'directory'`: Astro will generate a directory with a nested `index.html` file for each page. (e.g. `src/pages/about.astro` and `src/pages/about/index.astro` both build the file `/about/index.html`)
		 *   - `'preserve'`: Astro will generate HTML files exactly as they appear in your source folder. (e.g. `src/pages/about.astro` builds `/about.html` and `src/pages/about/index.astro` builds the file `/about/index.html`)
		 *
		 * The following example generates `page.html` instead of `page/index.html` during the build:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   build: {
		 *     format: 'file'
		 *   }
		 * });
		 * ```
		 *
		 * #### Effect on `Astro.url`
		 *
		 * Setting `build.format` controls what `Astro.url` is set to during the build. When it is:
		 * - `directory` - The `Astro.url.pathname` will include a trailing slash to mimic folder behavior. (e.g. `/foo/`)
		 * - `file` - The `Astro.url.pathname` will include `.html`. (e.g. `/foo.html`)
		 * - `preserve` - The `Astro.url.pathname` matches the generated file for each page: index pages include a trailing slash (e.g. `/foo/`), while non-index pages include `.html` (e.g. `/foo.html`).
		 *
		 * This means that when you create relative URLs using `new URL('./relative', Astro.url)`, you will get consistent behavior between dev and build.
		 *
		 * To prevent inconsistencies with trailing slash behavior in dev, you can restrict the [`trailingSlash` option](https://docs.astro.build/en/reference/configuration-reference/#trailingslash) to `'always'` or `'never'` depending on your build format:
		 * - `directory` - Set `trailingSlash: 'always'`
		 * - `file` - Set `trailingSlash: 'never'`
		 */
		format?: 'file' | 'directory' | 'preserve';
		/**
		 * @docs
		 * @name build.client
		 * @type {string}
		 * @default `'./client/'`
		 * @version 1.5.0
		 * @description
		 * Controls the output directory of your client-side CSS and JavaScript when building a website with on-demand rendered pages. The value is relative to the [configured `outDir`](https://docs.astro.build/en/reference/configuration-reference/#outdir).
		 *
		 * The following example sets the client output directory to `./client`:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   output: 'server',
		 *   build: {
		 *     client: './client'
		 *   }
		 * });
		 * ```
		 */
		client?: string;
		/**
		 * @docs
		 * @name build.server
		 * @type {string}
		 * @default `'./server/'`
		 * @version 1.5.0
		 * @description
		 * Controls the output directory of server JavaScript when building a website with on-demand rendered pages. The value is relative to the [configured `outDir`](https://docs.astro.build/en/reference/configuration-reference/#outdir).
		 *
		 * The following example sets the server output directory to `./server`:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   build: {
		 *     server: './server'
		 *   }
		 * });
		 * ```
		 */
		server?: string;
		/**
		 * @docs
		 * @name build.assets
		 * @type {string}
		 * @default `'_astro'`
		 * @see outDir
		 * @version 2.0.0
		 * @description
		 * Specifies the directory in the build output where Astro-generated assets (bundled JS and CSS for example) should live.
		 *
		 * The following example outputs the assets to a `_custom` directory:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   build: {
		 *     assets: '_custom'
		 *   }
		 * });
		 * ```
		 */
		assets?: string;
		/**
		 * @docs
		 * @name build.assetsPrefix
		 * @type {string | Record<string, string>}
		 * @version 2.2.0
		 * @description
		 * Specifies the prefix for Astro-generated asset links. Use this if you serve assets from a different domain than the current site.
		 *
		 * This requires uploading the assets in your local `./dist/_astro` folder to a corresponding `/_astro/` folder on the remote domain.
		 * To rename the `_astro` path, specify a new directory in [`build.assets`](https://docs.astro.build/en/reference/configuration-reference/#buildassets).
		 *
		 * To fetch all assets uploaded to the same domain (e.g. `https://cdn.example.com/_astro/...`), set `assetsPrefix` to the root domain as a string (regardless of your `base` configuration):
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   build: {
		 *     assetsPrefix: 'https://cdn.example.com'
		 *   }
		 * });
		 * ```
		 *
		 * Since Astro v4.5, you can also pass an object to `assetsPrefix` to specify a different domain for each file type.
		 * In this case, a `fallback` property is required and will be used by default for any other files.
		 *
		 * The following example sets a domain for JavaScript files, another for CSS files, and a fallback for all other files:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   build: {
		 *     assetsPrefix: {
		 *       'js': 'https://js.cdn.example.com',
		 *       'mjs': 'https://js.cdn.example.com',
		 *       'css': 'https://css.cdn.example.com',
		 *       'fallback': 'https://cdn.example.com'
		 *     }
		 *   }
		 * });
		 * ```
		 *
		 */
		assetsPrefix?: AssetsPrefix;
		/**
		 * @docs
		 * @name build.serverEntry
		 * @type {string}
		 * @default `'entry.mjs'`
		 * @version 1.5.0
		 * @description
		 * Specifies the file name of the server entrypoint when building with on-demand rendering.
		 * This entrypoint is usually dependent on which host you are deploying to and will be set by your adapter for you.
		 *
		 * This file should end with `.mjs` so that the runtime detects that the file is a JavaScript module.
		 *
		 * The following example names the server entrypoint `main.mjs`:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   build: {
		 *     serverEntry: 'main.mjs'
		 *   }
		 * });
		 * ```
		 */
		serverEntry?: string;
		/**
		 * @docs
		 * @name build.redirects
		 * @type {boolean}
		 * @default `true`
		 * @version 2.6.0
		 * @description
		 * Specifies whether redirects will be output to HTML during the build.
		 * This option only applies to prerendered redirects. Astro treats redirects rendered on demand the same as all responses.
		 *
		 * This option is mostly meant for adapters that have special configuration files for redirects and do not need/want HTML based redirects.
		 *
		 * The following example disables HTML redirects:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   build: {
		 *     redirects: false
		 *   }
		 * });
		 * ```
		 */
		redirects?: boolean;
		/**
		 * @docs
		 * @name build.inlineStylesheets
		 * @type {('always' | 'auto' | 'never')}
		 * @default `'auto'`
		 * @version 2.6.0
		 * @description
		 * Controls whether project styles are sent to the browser in a separate css file or inlined into `<style>` tags. Choose from the following options:
		 *  - `'always'` - project styles are inlined into `<style>` tags
		 *  - `'auto'` - only stylesheets smaller than `ViteConfig.build.assetsInlineLimit` (default: 4kb) are inlined. Otherwise, project styles are sent in external stylesheets.
		 *  - `'never'` - project styles are sent in external stylesheets
		 *
		 * The following example sends all project styles in external stylesheets:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   build: {
		 *     inlineStylesheets: 'never',
		 *   },
		 * });
		 * ```
		 */
		inlineStylesheets?: 'always' | 'auto' | 'never';
		/**
		 * @docs
		 * @name build.concurrency
		 * @type { number }
		 * @default `1`
		 * @version 4.16.0
		 * @description
		 * The number of pages to build in parallel.
		 *
		 * **In most cases, you should not change the default value of `1`.**
		 *
		 * Use this option only when other attempts to reduce the overall rendering time (e.g. batch or cache long running tasks like fetch calls or data access) are not possible or are insufficient.
		 * If the number is set too high, page rendering may slow down due to insufficient memory resources and because JS is single-threaded.
		 *
		 * The following example builds two pages in parallel:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   build: {
		 *     concurrency: 2
		 *   }
		 * });
		 * ```
		 *
		 * :::caution[Breaking changes possible]
		 * This feature is stable and is not considered experimental. However, this feature is only intended to address difficult performance issues, and breaking changes may occur in a [minor release](https://docs.astro.build/en/upgrade-astro/#semantic-versioning) to keep this option as performant as possible. Please check the [Astro CHANGELOG](https://github.com/withastro/astro/blob/refs/heads/next/packages/astro/CHANGELOG.md) for every minor release if you are using this feature.
		 * :::
		 */
		concurrency?: number;
	};

	/**
	 * @docs
	 * @kind heading
	 * @name Server options
	 * @description
	 * Customize the Astro dev server, used by both `astro dev` and `astro preview`.
	 *
	 * The following example sets the dev server port and listens on all addresses:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   server: { port: 1234, host: true}
	 * });
	 * ```
	 *
	 * To set different configuration based on the command run ("dev", "preview"), you can also pass a function to this configuration option.
	 *
	 * The following example uses a different port for `astro dev` and `astro preview`:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   server: ({ command }) => ({ port: command === 'dev' ? 4321 : 4000 })
	 * });
	 * ```
	 */
	server?: ServerConfig | ((options: { command: 'dev' | 'preview' }) => ServerConfig);

	/**
	 * @docs
	 * @name server.host
	 * @type {string | boolean}
	 * @default `false`
	 * @version 0.24.0
	 * @description
	 * Sets which network IP addresses the server should listen on (i.e. non-localhost IPs).
	 * - `false` - do not expose on a network IP address
	 * - `true` - listen on all addresses, including LAN and public addresses
	 * - `[custom-address]` - expose on a network IP address at `[custom-address]` (e.g. `192.168.0.1`)
	 */

	/**
	 * @docs
	 * @name server.port
	 * @type {number}
	 * @default `4321`
	 * @description
	 * Sets which port the server should listen on.
	 *
	 * If the given port is already in use, Astro will automatically try the next available port.
	 *
	 * The following example sets the port to `8080`:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   server: { port: 8080 }
	 * });
	 * ```
	 */

	/**
	 * @docs
	 * @name server.allowedHosts
	 * @type {string[] | true}
	 * @default `[]`
	 * @version 5.4.0
	 * @description
	 * A list of hostnames that Astro is allowed to respond to. When the value is set to `true`, any hostname is allowed.
	 *
	 * The following example allows two hostnames:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   server: {
	 *     allowedHosts: ['staging.example.com', 'qa.example.com']
	 *   }
	 * });
	 * ```
	 */

	/**
	 * @docs
	 * @name server.open
	 * @type {string | boolean}
	 * @default `false`
	 * @version 4.1.0
	 * @description
	 * Controls whether the dev server should open in your browser window on startup.
	 *
	 * Pass a full URL string (e.g. "http://example.com") or a pathname (e.g. "/about") to specify the URL to open.
	 *
	 * The following example opens the `/about` page when the server starts:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   server: { open: "/about" }
	 * });
	 * ```
	 */

	/**
	 * @docs
	 * @name server.headers
	 * @typeraw {OutgoingHttpHeaders}
	 * @default `{}`
	 * @version 1.7.0
	 * @description
	 * Sets custom HTTP response headers to send in `astro dev` and `astro preview`.
	 */

	/**
	 * @docs
	 * @kind heading
	 * @type {object | false}
	 * @version 5.7.0
	 * @name Session options
	 * @description
	 * Configures session storage for your Astro project. This is used to store session data in a persistent way, so that it can be accessed across different requests.
	 *
	 * Some adapters may provide a default session driver, but you can override it with your own configuration:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig, sessionDrivers } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   session: {
	 *     driver: sessionDrivers.redis({
	 *       // The options are driver-dependent and some may be required.
	 *       url: process.env.REDIS_URL
	 *     }),
	 *   }
	 * });
	 * ```
	 *
	 * Session drivers are configured at build time. This means environment variables used in the driver configuration are inlined. You must create your own driver entrypoint to [override the configuration at runtime](https://docs.astro.build/en/guides/sessions/#overriding-the-configuration-at-runtime).
	 *
	 * Since Astro v7.2.0, you can opt out of session support by setting the option to `false`. When sessions are disabled, the session runtime is excluded from the SSR bundle, and adapters skip wiring their default session driver. This is useful for serverless and edge runtimes where bundle parse time is sensitive.
	 *
	 * The following example disables sessions:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   session: false,
	 * });
	 * ```
	 *
	 * See [the sessions guide](https://docs.astro.build/en/guides/sessions/) for more information.
	 */
	session?: SessionConfig<TDriver> | false;

	/**
	 * @docs
	 * @name session.driver
	 * @type {SessionDriverConfig | undefined}
	 * @version 5.7.0
	 * @description
	 * The driver to use for session storage. The [Node](https://docs.astro.build/en/guides/integrations-guide/node/#sessions), [Cloudflare](https://docs.astro.build/en/guides/integrations-guide/cloudflare/#sessions), and [Netlify](https://docs.astro.build/en/guides/integrations-guide/netlify/#sessions) adapters automatically configure a default driver for you, but you can specify your own if you would prefer or if you are using an adapter that does not provide one.
	 *
	 * The following example uses a Redis driver with the Vercel adapter:
	 *
	 * ```js ins={8-10} ins=" sessionDrivers "
	 * // astro.config.mjs
	 * import { defineConfig, sessionDrivers } from 'astro/config'
	 * import vercel from '@astrojs/vercel'
	 *
	 * export default defineConfig({
	 *   adapter: vercel(),
	 *   session: {
	 *     driver: sessionDrivers.redis({
	 *       url: process.env.REDIS_URL
	 *     }),
	 *   }
	 * });
	 * ```
	 *
	 * :::note
	 * Some drivers may need extra packages to be installed. Some drivers may also require environment variables or credentials to be set. See the [Unstorage documentation](https://unstorage.unjs.io/drivers) for more information.
	 * :::
	 */

	/**
	 * @docs
	 * @name session.options
	 * @type {Record<string, unknown> | undefined}
	 * @version 5.7.0
	 * @default `{}`
	 * @description
	 * :::caution[Deprecated]
	 * This is deprecated and will be removed in a future major version. Instead, pass options to the driver function.
	 * :::
	 *
	 * The driver-specific options to use for session storage. The options depend on the driver you are using. See the [Unstorage documentation](https://unstorage.unjs.io/drivers) for more information on the options available for each driver.
	 *
	 * The following example passes a URL to the Redis driver:
	 *
	 * ```js ins={7-9}
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   session: {
	 *     driver: "redis",
	 *     options: {
	 *       url: process.env.REDIS_URL
	 *     },
	 *   }
	 * });
	 * ```
	 */

	/**
	 * @docs
	 * @name session.cookie
	 * @type {string | AstroCookieSetOptions | undefined}
	 * @version 5.7.0
	 * @default `{ name: "astro-session", sameSite: "lax", httpOnly: true, secure: true }`
	 * @description
	 * The session cookie configuration. If set to a string, it will be used as the cookie name.
	 * Alternatively, you can pass an object with additional options. These will be merged with the defaults.
	 *
	 * The following example sets a custom cookie name:
	 *
	 * ```js ins={6}
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   session: {
	 *     cookie: "my-session-cookie",
	 *   }
	 * });
	 * ```
	 *
	 * The following example passes an object with additional cookie options:
	 *
	 * ```js ins={6-10}
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   session: {
	 *     cookie: {
	 *       name: "my-session-cookie",
	 *       sameSite: "lax",
	 *       secure: true,
	 *     }
	 *   }
	 * });
	 * ```
	 */

	/**
	 * @docs
	 * @name session.ttl
	 * @version 5.7.0
	 * @type {number | undefined}
	 * @default `Infinity`
	 * @description
	 * An optional default time-to-live expiration period for session values, in seconds.
	 *
	 * By default, session values persist until they are deleted or the session is destroyed, and do not automatically expire because a particular amount of time has passed.
	 * Set `session.ttl` to add a default expiration period for your session values. Passing a `ttl` option to [`session.set()`](https://docs.astro.build/en/reference/api-reference/#sessionset) will override the global default
	 * for that individual entry.
	 *
	 * The following example sets a default expiration period of 1 hour (3600 seconds):
	 *
	 * ```js ins={6}
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   session: {
	 *     ttl: 3600,
	 *   }
	 * });
	 * ```
	 * :::note
	 * Setting a value for `ttl` does not automatically delete the value from storage after the time limit has passed.
	 *
	 * Values from storage will only be deleted when there is an attempt to access them after the `ttl` period has expired. At this time, the session value will be undefined and only then will the value be deleted.
	 *
	 * Individual drivers may also support a `ttl` option that will automatically delete sessions after the specified time. See your chosen driver's documentation for more information.
	 * :::
	 */

	/**
	 * @docs
	 * @kind heading
	 * @name Dev toolbar options
	 */
	devToolbar?: {
		/**
		 * @docs
		 * @name devToolbar.enabled
		 * @type {boolean}
		 * @default `true`
		 * @version 4.0.0
		 * @description
		 * Whether to enable the Astro dev toolbar. This toolbar allows you to inspect your page islands, see helpful audits on performance and accessibility, and more.
		 *
		 * This option is scoped to the entire project, to only disable the toolbar for yourself, run `npm run astro preferences disable devToolbar`. To disable the toolbar for all your Astro projects, run `npm run astro preferences disable devToolbar --global`.
		 */
		enabled: boolean;

		/**
		 * @docs
		 * @name devToolbar.placement
		 * @version 5.17.0
		 * @type {'bottom-left' | 'bottom-center' | 'bottom-right'}
		 * @default `'bottom-center'`
		 * @description
		 * Sets the default position of the Astro dev toolbar on the screen.
		 *
		 * Users can still change the placement of the toolbar in the toolbar settings UI. Once changed, the toolbar saves the user's preference in `localStorage`, which overrides this configuration value.
		 */
		placement?: 'bottom-left' | 'bottom-center' | 'bottom-right';
	};

	/**
	 * @docs
	 * @kind heading
	 * @name Prefetch options
	 * @type {boolean | object}
	 * @version 3.5.0
	 * @description
	 * Enables prefetching for links on your site to provide faster page transitions.
	 * (Enabled by default on pages using the `<ClientRouter />` router. Set `prefetch: false` to opt out of this behavior.)
	 *
	 * This configuration automatically adds a prefetch script to every page in the project giving you access to the `data-astro-prefetch` attribute.
	 * Add this attribute to any `<a />` link on your page to enable prefetching for that page.
	 *
	 * The following example enables prefetching for a link to the `/about` page:
	 *
	 * ```html
	 * <a href="/about" data-astro-prefetch>About</a>
	 * ```
	 *
	 * Further customize the default prefetching behavior using the [`prefetch.defaultStrategy`](https://docs.astro.build/en/reference/configuration-reference/#prefetchdefaultstrategy) and [`prefetch.prefetchAll`](https://docs.astro.build/en/reference/configuration-reference/#prefetchprefetchall) options.
	 *
	 * See the [prefetch guide](https://docs.astro.build/en/guides/prefetch/) for more information.
	 */
	prefetch?:
		| boolean
		| {
				/**
				 * @docs
				 * @name prefetch.prefetchAll
				 * @type {boolean}
				 * @description
				 * Enables prefetching for all links, including those without the `data-astro-prefetch` attribute.
				 * This value defaults to `true` when using the `<ClientRouter />` router. Otherwise, the default value is `false`.
				 *
				 * The following example prefetches all links:
				 *
				 * ```js
				 * // astro.config.mjs
				 * import { defineConfig } from 'astro/config';
				 *
				 * export default defineConfig({
				 *   prefetch: {
				 *     prefetchAll: true,
				 *   },
				 * });
				 * ```
				 *
				 * When set to `true`, you can disable prefetching individually by setting `data-astro-prefetch="false"` on any individual links.
				 *
				 * The following example disables prefetching for a link to the `/about` page:
				 *
				 * ```html
				 * <a href="/about" data-astro-prefetch="false">About</a>
				 * ```
				 */
				prefetchAll?: boolean;

				/**
				 * @docs
				 * @name prefetch.defaultStrategy
				 * @type {'tap' | 'hover' | 'viewport' | 'load'}
				 * @default `'hover'`
				 * @description
				 * The default prefetch strategy to use when the `data-astro-prefetch` attribute is set on a link with no value.
				 *
				 * - `'tap'`: Prefetch just before you click on the link.
				 * - `'hover'`: Prefetch when you hover over or focus on the link. (default)
				 * - `'viewport'`: Prefetch as the links enter the viewport.
				 * - `'load'`: Prefetch all links on the page after the page is loaded.
				 *
				 * You can override this default value and select a different strategy for any individual link by setting a value on the attribute.
				 *
				 * The following example prefetches a link to the `/about` page when it enters the viewport:
				 *
				 * ```html
				 * <a href="/about" data-astro-prefetch="viewport">About</a>
				 * ```
				 */
				defaultStrategy?: 'tap' | 'hover' | 'viewport' | 'load';
		  };

	/**
	 * @docs
	 * @kind heading
	 * @name Cache options
	 * @type {object}
	 * @default `undefined`
	 * @version 7.0.0
	 * @description
	 * Enables route caching for responses rendered on demand. Provides a platform-agnostic API for caching rendered pages and API responses, with pluggable providers that adapters can configure automatically.
	 *
	 * The following example uses the in-memory cache provider and sets a cache rule for blog pages:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig, memoryCache } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   cache: {
	 *     provider: memoryCache(),
	 *   },
	 *   routeRules: {
	 *     '/blog/[...path]': { maxAge: 300, swr: 60 },
	 *   },
	 * });
	 * ```
	 *
	 * Use `Astro.cache.set()` in routes and `context.cache.set()` in middleware or endpoints to control caching per-request.
	 */
	cache?: {
		/**
		 * @docs
		 * @name cache.provider
		 * @type {CacheProviderConfig}
		 * @version 7.0.0
		 * @description
		 * Controls how Astro caches responses.
		 *
		 * Use the provider's config function to get type-safe configuration:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig, memoryCache } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   cache: { provider: memoryCache() },
		 * });
		 * ```
		 */
		provider?: CacheProviderConfig;
	};

	/**
	 * @docs
	 * @kind heading
	 * @name Image options
	 */
	image?: {
		/**
		 * @docs
		 * @name image.endpoint
		 * @type {{route: string, entrypoint: undefined | string}}
		 * @default `{route: '/_image', entrypoint: undefined}`
		 * @version 3.1.0
		 * @description
		 * Sets the endpoint to use for image optimization in development and with on-demand rendering. The `entrypoint` property can be set to `undefined` to use the default image endpoint.
		 *
		 * The following example uses a custom image endpoint at `/custom_endpoint`:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   image: {
		 *     endpoint: {
		 *       route: '/custom_endpoint',
		 *       entrypoint: 'src/my_endpoint.ts',
		 *     },
		 *   },
		 * });
		 * ```
		 */
		endpoint?: {
			route: '/_image' | (string & {});
			entrypoint: undefined | string;
		};

		/**
		 * @docs
		 * @name image.service
		 * @typeraw {{entrypoint: 'astro/assets/services/sharp' | string, config: Record<string, any>} | {build: ImageServiceConfig, runtime: ImageServiceConfig}}
		 * @default `{entrypoint: 'astro/assets/services/sharp', config: {}}`
		 * @version 2.1.0
		 * @description
		 * Sets which image service is used for Astro’s assets support.
		 *
		 * The value should be an object with an entrypoint for the image service to use and optionally, a config object to pass to the service.
		 *
		 * The service entrypoint can be either one of the included services, or a third-party package.
		 *
		 * The following example enables the Sharp image service with a custom configuration:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   image: {
		 *     service: {
		 *       entrypoint: 'astro/assets/services/sharp',
		 *       config: {
		 *         limitInputPixels: false,
		 *         webp: {
		 *           effort: 6,
		 *           alphaQuality: 80,
		 *         },
		 *         jpeg: {
		 *           mozjpeg: true,
		 *         },
		 *       },
		 *     },
		 *   },
		 * });
		 * ```
		 *
		 * Since Astro v7.4, you can also configure different `build` and `runtime` services. The `build` service optimizes images on prerendered pages when you build your site, and is also used during development. The `runtime` service handles images on on-demand rendered pages and the [image endpoint](#imageendpoint) of your deployed site.
		 *
		 * The following example uses Sharp to optimize images on prerendered pages, and an image CDN for on-demand rendered pages:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   image: {
		 *     service: {
		 *       build: { entrypoint: 'astro/assets/services/sharp' },
		 *       runtime: { entrypoint: 'my-image-cdn-service' },
		 *     },
		 *   },
		 * });
		 * ```
		 *
		 * Images on prerendered pages are always generated in Node during the build, so you can use Sharp as the `build` service even if your adapter prerenders pages in another runtime (e.g. Cloudflare's `workerd`).
		 */
		service?: ImageServiceConfig | ImageServiceTargets;
		/**
		 * @docs
		 * @name image.service.config.limitInputPixels
		 * @kind h4
		 * @type {number | boolean}
		 * @default `true`
		 * @version 4.1.0
		 * @description
		 * Whether to limit the size of images that the Sharp image service will process.
		 *
		 * Set `false` to bypass the default image size limit for the Sharp image service and process large images.
		 */

		/**
		 * @docs
		 * @name image.service.config.kernel
		 * @kind h4
		 * @type {string | undefined}
		 * @default `undefined`
		 * @version 5.17.0
		 * @description
		 * The default [kernel used for resizing images](https://sharp.pixelplumbing.com/api-resize/#resize) in the Sharp image service.
		 *
		 * By default this is `undefined`, which maps to Sharp's default kernel of `lanczos3`.
		 */

		/**
		 * @docs
		 * @name image.service.config.jpeg
		 * @kind h4
		 * @type {Record<string, any> | undefined}
		 * @default `undefined`
		 * @version 6.1.0
		 * @description
		 * The default encoder options passed to `sharp().jpeg()` when using Astro's built-in Sharp image service.
		 *
		 * This can be used for options such as `mozjpeg`, `progressive`, `chromaSubsampling`, or a default `quality`.
		 * Per-image `quality` values from `<Image />`, `<Picture />`, and `getImage()` still take precedence.
		 */

		/**
		 * @docs
		 * @name image.service.config.webp
		 * @kind h4
		 * @type {Record<string, any> | undefined}
		 * @default `undefined`
		 * @version 6.1.0
		 * @description
		 * The default encoder options passed to `sharp().webp()` when using Astro's built-in Sharp image service.
		 *
		 * This can be used for options such as `effort`, `alphaQuality`, `lossless`, `nearLossless`, or a default `quality`.
		 * Per-image `quality` values from `<Image />`, `<Picture />`, and `getImage()` still take precedence.
		 */

		/**
		 * @docs
		 * @name image.service.config.avif
		 * @kind h4
		 * @type {Record<string, any> | undefined}
		 * @default `undefined`
		 * @version 6.1.0
		 * @description
		 * The default encoder options passed to `sharp().avif()` when using Astro's built-in Sharp image service.
		 *
		 * This can be used for options such as `effort`, `chromaSubsampling`, `bitdepth`, `lossless`, or a default `quality`.
		 * Per-image `quality` values from `<Image />`, `<Picture />`, and `getImage()` still take precedence.
		 */

		/**
		 * @docs
		 * @name image.service.config.png
		 * @kind h4
		 * @type {Record<string, any> | undefined}
		 * @default `undefined`
		 * @version 6.1.0
		 * @description
		 * The default encoder options passed to `sharp().png()` when using Astro's built-in Sharp image service.
		 *
		 * This can be used for options such as `compressionLevel`, `effort`, `palette`, or a default `quality`.
		 * Per-image `quality` values from `<Image />`, `<Picture />`, and `getImage()` still take precedence.
		 */

		/**
		 * @docs
		 * @name image.dangerouslyProcessSVG
		 * @type {boolean}
		 * @default `false`
		 * @version 6.3.0
		 * @description
		 * Allows the image optimization pipeline to process SVG source images.
		 *
		 * This is disabled by default as specifically formed SVGs can be prohibitively expensive to process and used by malicious actors to execute denial of service attacks. Only enable this option if you trust the source of your SVG images and understand the risks of processing them.
		 */
		dangerouslyProcessSVG?: boolean;

		/**
		 * @docs
		 * @name image.domains
		 * @type {string[]}
		 * @default `[]`
		 * @version 2.10.10
		 * @description
		 * Defines a list of permitted image source domains for remote image optimization. No other remote images will be optimized by Astro.
		 *
		 * This option requires an array of individual domain names as strings. Wildcards are not permitted. Instead, use [`image.remotePatterns`](https://docs.astro.build/en/reference/configuration-reference/#imageremotepatterns) to define a list of allowed source URL patterns.
		 *
		 * Each domain allows `http` and `https` URLs from that host.
		 *
		 * The following example allows remote image optimization from a single domain:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   image: {
		 *     domains: ['astro.build'],
		 *   },
		 * });
		 * ```
		 */
		domains?: string[];

		/**
		 * @docs
		 * @name image.remotePatterns
		 * @type {RemotePattern[]}
		 * @default `[]`
		 * @version 2.10.10
		 * @description
		 * Defines a list of permitted image source URL patterns for remote image optimization.
		 *
		 * `remotePatterns` accepts four properties:
		 * - `protocol`
		 * - `hostname`
		 * - `port`
		 * - `pathname`
		 *
		 * The following example allows processing all images from your AWS S3 bucket:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   image: {
		 *     remotePatterns: [{
		 *       protocol: 'https',
		 *       hostname: '**.amazonaws.com',
		 *     }],
		 *   },
		 * });
		 * ```
		 *
		 * A pattern without a `protocol` allows `http` and `https`. Any other protocol must be set explicitly: to allow data URIs, add a pattern with `protocol: 'data'`. A pattern without a `port` allows any port, and a `port` also matches URLs that use that protocol's default port (e.g. `port: '443'` matches `https://example.com`).
		 *
		 * You can use wildcards to define the permitted `hostname` and `pathname` values as described below. Otherwise, only the exact values provided will be configured.
		 *
		 * `hostname` patterns:
		 *   - Start with `**.` to allow all subdomains (like `endsWith`).
		 *   - Start with `*.` to allow only one level of subdomain.
		 *
		 * `pathname` patterns:
		 *   - End with `/**` to allow all sub-routes (like `startsWith`).
		 *   - End with `/*` to allow only one level of sub-route.
		 *
		 * HTTP redirects are also followed when an image URL matches a remote pattern. The final destination URL must be among the allowed remote patterns to be loaded.
		 *
		 */
		remotePatterns?: Partial<RemotePattern>[];

		/**
		 * @docs
		 * @name image.responsiveStyles
		 * @type {boolean}
		 * @default `false`
		 * @version 5.10.0
		 * @description
		 * Whether to automatically add global styles for responsive images. You should enable this option unless you are styling the images yourself.
		 *
		 * This option is only used when `layout` is set to `constrained`, `full-width`, or `fixed` using the configuration or the `layout` prop on the image component.
		 *
		 * See [the images docs](https://docs.astro.build/en/guides/images/#responsive-image-styles) for more information.
		 */
		responsiveStyles?: boolean;
		/**
		 * @docs
		 * @name image.layout
		 * @typeraw {'constrained' | 'full-width' | 'fixed' | 'none'}
		 * @default `undefined`
		 * @version 5.10.0
		 * @description
		 * The default layout type for responsive images. Can be overridden by the `layout` prop on the image component.
		 * - `constrained` - The image will scale to fit the container, maintaining its aspect ratio, but will not exceed the specified dimensions.
		 * - `fixed` - The image will maintain its original dimensions.
		 * - `full-width` - The image will scale to fit the container, maintaining its aspect ratio.
		 *
		 * See [the `layout` component property](https://docs.astro.build/en/reference/modules/astro-assets/#layout) for more details.
		 */
		layout?: ImageLayout | undefined;
		/**
		 * @docs
		 * @name image.objectFit
		 * @type {ImageFit}
		 * @default `"cover"`
		 * @version 5.10.0
		 * @description
		 * The [`object-fit` CSS property value](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/object-fit) for responsive images. Can be overridden by the `fit` prop on the image component.
		 * Requires a value for `layout` to be set.
		 *
		 * See [the `fit` component property](https://docs.astro.build/en/reference/modules/astro-assets/#fit) for more details.
		 */
		objectFit?: ImageFit;
		/**
		 * @docs
		 * @name image.objectPosition
		 * @type {string}
		 * @default `"center"`
		 * @version 5.10.0
		 * @description
		 * The default [`object-position` CSS property value](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/object-position) for responsive images. Can be overridden by the `position` prop on the image component.
		 * Requires a value for `layout` to be set.
		 *
		 * See [the `position` component property](https://docs.astro.build/en/reference/modules/astro-assets/#position) for more details.
		 */
		objectPosition?: string;
		/**
		 * @docs
		 * @name image.breakpoints
		 * @type {number[]}
		 * @default `[640, 750, 828, 1080, 1280, 1668, 2048, 2560] | [640, 750, 828, 960, 1080, 1280, 1668, 1920, 2048, 2560, 3200, 3840, 4480, 5120, 6016]`
		 * @version 5.10.0
		 * @description
		 * A list of breakpoints used to generate responsive images. This requires a value for [`layout`](https://docs.astro.build/en/reference/configuration-reference/#imagelayout) to be set.
		 *
		 * The full list is not normally used, but is filtered according to the source and output size. The defaults used depend on whether a local or remote image service is used. For remote services the more comprehensive list is used, because only the required sizes are generated. For local services, the list is shorter to reduce the number of images generated.
		 */
		breakpoints?: number[];
	};

	/**
	 * @docs
	 * @kind heading
	 * @name Markdown options
	 */
	markdown?: {
		/**
		 * @docs
		 * @name markdown.shikiConfig
		 * @typeraw {Partial<ShikiConfig>}
		 * @description
		 * Configures Shiki, the default syntax highlighter.
		 *
		 * The following example shows the options available in the `markdown.shikiConfig` object:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   markdown: {
		 *     shikiConfig: {
		 *       // Choose from Shiki's built-in themes (or add your own)
		 *       // https://shiki.style/themes
		 *       theme: 'dracula',
		 *       // Alternatively, provide multiple themes
		 *       // See note below for using dual light/dark themes
		 *       themes: {
		 *         light: 'github-light',
		 *         dark: 'github-dark',
		 *       },
		 *       // Disable the default colors
		 *       // https://shiki.style/guide/dual-themes#without-default-color
		 *       // (Added in v4.12.0)
		 *       defaultColor: false,
		 *       // Add custom languages
		 *       // Note: Shiki has countless langs built-in, including .astro!
		 *       // https://shiki.style/languages
		 *       langs: [],
		 *       // Add custom aliases for languages
		 *       // Map an alias to a Shiki language ID: https://shiki.style/languages#bundled-languages
		 *       // https://shiki.style/guide/load-lang#custom-language-aliases
		 *       langAlias: {
		 *         cjs: "javascript"
		 *       },
		 *       // Enable word wrap to prevent horizontal scrolling
		 *       wrap: true,
		 *       // Add custom transformers: https://shiki.style/guide/transformers
		 *       // Find common transformers: https://shiki.style/packages/transformers
		 *       transformers: [],
		 *     },
		 *   },
		 * });
		 * ```
		 *
		 * See the [code syntax highlighting guide](https://docs.astro.build/en/guides/syntax-highlighting/) for usage and examples.
		 */
		shikiConfig?: Partial<ShikiConfig>;

		/**
		 * @docs
		 * @name markdown.syntaxHighlight
		 * @type {SyntaxHighlightConfig | SyntaxHighlightConfigType | false}
		 * @default `{ type: 'shiki', excludeLangs: ['math'] }`
		 * @description
		 * Which syntax highlighter to use for Markdown code blocks (\`\`\`), if any. This determines the CSS classes that Astro will apply to your Markdown code blocks.
		 *
		 * - `shiki` - use the [Shiki](https://shiki.style) highlighter (`github-dark` theme configured by default)
		 * - `prism` - use the [Prism](https://prismjs.com/) highlighter and [provide your own Prism stylesheet](https://docs.astro.build/en/guides/syntax-highlighting/#add-a-prism-stylesheet)
		 * - `false` - do not apply syntax highlighting.
		 *
		 * The following example uses Prism to highlight Markdown code blocks:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   markdown: {
		 *     syntaxHighlight: 'prism',
		 *   }
		 * });
		 * ```
		 *
		 * For more control over syntax highlighting, you can instead specify a configuration object with the properties listed below.
		 */
		syntaxHighlight?:
			| {
					/**
					 * @docs
					 * @name markdown.syntaxHighlight.type
					 * @kind h4
					 * @type {'shiki' | 'prism'}
					 * @default `'shiki'`
					 * @version 5.5.0
					 * @description
					 * The default CSS classes to apply to Markdown code blocks.
					 * (If no other syntax highlighting configuration is needed, you can instead set `markdown.syntaxHighlight` directly to `shiki`, `prism`, or `false`.)
					 *
					 */
					type?: SyntaxHighlightConfigType;

					/**
					 * @docs
					 * @name markdown.syntaxHighlight.excludeLangs
					 * @kind h4
					 * @type {string[]}
					 * @default `['math']`
					 * @version 5.5.0
					 * @description
					 * An array of languages to exclude from the default syntax highlighting specified in `markdown.syntaxHighlight.type`.
					 * This can be useful when using tools that create diagrams from Markdown code blocks, such as Mermaid.js and D2.
					 *
					 * The following example excludes Mermaid and math code blocks from syntax highlighting:
					 *
					 * ```js
					 * // astro.config.mjs
					 * import { defineConfig } from 'astro/config';
					 *
					 * export default defineConfig({
					 *   markdown: {
					 *     syntaxHighlight: {
					 *       type: 'shiki',
					 *       excludeLangs: ['mermaid', 'math'],
					 *     },
					 *   },
					 * });
					 * ```
					 *
					 * */
					excludeLangs?: string[];
			  }
			| SyntaxHighlightConfigType
			| false;
		/**
		 * @docs
		 * @name markdown.remarkPlugins
		 * @type {RemarkPlugins}
		 * @deprecated This property is deprecated and will be removed in a future major version. Pass plugins to the configured [`markdown.processor`](https://docs.astro.build/en/reference/configuration-reference/#markdownprocessor) instead.
		 *
		 * Learn more about [setting up a Markdown processor](https://docs.astro.build/en/guides/markdown-content/#setting-up-a-markdown-processor) and [using plugins](https://docs.astro.build/en/guides/markdown-content/#markdown-processor-plugins) in the Markdown guide.
		 * @default `[]`
		 * @description
		 * Passes [remark plugins](https://github.com/remarkjs/remark) to customize how your Markdown is built. You can import and apply the plugin function (recommended), or pass the plugin name as a string.
		 *
		 * The following example applies the `remark-toc` plugin with options:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 * import remarkToc from 'remark-toc';
		 *
		 * export default defineConfig({
		 *   markdown: {
		 *     remarkPlugins: [ [remarkToc, { heading: "contents"} ] ]
		 *   }
		 * });
		 * ```
		 */
		remarkPlugins?: RemarkPlugins;
		/**
		 * @docs
		 * @name markdown.rehypePlugins
		 * @type {RehypePlugins}
		 * @deprecated This property is deprecated and will be removed in a future major version. Pass plugins to the configured [`markdown.processor`](https://docs.astro.build/en/reference/configuration-reference/#markdownprocessor) instead.
		 *
		 * Learn more about [setting up a Markdown processor](https://docs.astro.build/en/guides/markdown-content/#setting-up-a-markdown-processor) and [using plugins](https://docs.astro.build/en/guides/markdown-content/#markdown-processor-plugins) in the Markdown guide.
		 * @default `[]`
		 * @description
		 * Passes [rehype plugins](https://github.com/remarkjs/remark-rehype) to customize how your Markdown's output HTML is processed. You can import and apply the plugin function (recommended), or pass the plugin name as a string.
		 *
		 * The following example applies the `rehype-accessible-emojis` plugin:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 * import { rehypeAccessibleEmojis } from 'rehype-accessible-emojis';
		 *
		 * export default defineConfig({
		 *   markdown: {
		 *     rehypePlugins: [rehypeAccessibleEmojis]
		 *   }
		 * });
		 * ```
		 */
		rehypePlugins?: RehypePlugins;
		/**
		 * @docs
		 * @name markdown.gfm
		 * @type {boolean}
		 * @default `true`
		 * @version 2.0.0
		 * @deprecated This property is deprecated and will be removed in a future major version. Pass it to the configured [`markdown.processor`](https://docs.astro.build/en/reference/configuration-reference/#markdownprocessor) instead. Use `gfm` for `unified()` or `features.gfm` for `satteri()`.
		 *
		 * Learn more about [setting up a Markdown processor](https://docs.astro.build/en/guides/markdown-content/#setting-up-a-markdown-processor) and [using GitHub Flavored Markdown](https://docs.astro.build/en/guides/markdown-content/#github-flavored-markdown) in the Markdown guide.
		 * @description
		 * Whether to use [GitHub Flavored Markdown](https://github.com/remarkjs/remark-gfm).
		 *
		 * To disable this, set the `gfm` flag to `false`:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   markdown: {
		 *     gfm: false,
		 *   }
		 * });
		 * ```
		 */
		gfm?: boolean;

		/**
		 * @docs
		 * @name markdown.smartypants
		 * @type {boolean | Smartypants}
		 * @default `true`
		 * @version 2.0.0
		 * @deprecated This property is deprecated and will be removed in a future major version. Pass it to the configured [`markdown.processor`](https://docs.astro.build/en/reference/configuration-reference/#markdownprocessor) instead. Use `smartypants` for `unified()` or `features.smartPunctuation` for `satteri()`.
		 *
		 * Learn more about [setting up a Markdown processor](https://docs.astro.build/en/guides/markdown-content/#setting-up-a-markdown-processor) and [using smart punctuation](https://docs.astro.build/en/guides/markdown-content/#smart-punctuation) in the Markdown guide.
		 * @description
		 * Whether to use the [SmartyPants formatter](https://daringfireball.net/projects/smartypants/) to transform straight quotes into smart quotes, dashes into en/em dashes, and triple dots into ellipses.
		 *
		 * To disable this, set the `smartypants` flag to `false`.
		 *
		 * For more control over typography, you can instead specify a configuration object with the [properties supported by `retext-smartypants`](https://github.com/retextjs/retext-smartypants?tab=readme-ov-file#fields).
		 */
		smartypants?: boolean | Smartypants;

		/**
		 * @docs
		 * @name markdown.remarkRehype
		 * @type {RemarkRehype}
		 * @deprecated This property is deprecated and will be removed in a future major version.
		 *
		 * To configure footnotes, pass `remarkRehype` to the `unified()` processor or `features.gfm.footnotes` to the `satteri()` processor instead. Other `remark-rehype` options are only supported when using `unified()`.
		 *
		 * Learn more about [setting up a Markdown processor](https://docs.astro.build/en/guides/markdown-content/#setting-up-a-markdown-processor) and [using built-in features](https://docs.astro.build/en/guides/markdown-content/#built-in-features) in the Markdown guide.
		 * @default `{}`
		 * @version 1.1.0
		 * @description
		 * Passes options to [remark-rehype](https://github.com/remarkjs/remark-rehype#api).
		 *
		 * The following example sets the footnote labels to their default English values:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   markdown: {
		 *     remarkRehype: { footnoteLabel: "Footnotes", footnoteBackLabel: "Back to reference 1"},
		 *   },
		 * });
		 * ```
		 */
		remarkRehype?: RemarkRehype;

		/**
		 * @docs
		 * @name markdown.processor
		 * @type {MarkdownProcessor}
		 * @default `satteri()`
		 * @version 6.4.0
		 * @description
		 * Configures the [Markdown processor](https://docs.astro.build/en/guides/markdown-content/#markdown-processors) used to render `.md` files.
		 *
		 * Sätteri, Astro’s native Markdown pipeline, is the default processor. To configure it, install `@astrojs/markdown-satteri` and pass options to `satteri()`:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 * import { satteri } from '@astrojs/markdown-satteri';
		 *
		 * export default defineConfig({
		 *   markdown: {
		 *     processor: satteri({
		 *       features: { gfm: false },
		 *     }),
		 *   },
		 * });
		 * ```
		 *
		 * To keep the remark/rehype pipeline, install `@astrojs/markdown-remark` and pass `unified()`:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 * import { unified } from '@astrojs/markdown-remark';
		 * import remarkToc from 'remark-toc';
		 *
		 * export default defineConfig({
		 *   markdown: {
		 *     processor: unified({
		 *       remarkPlugins: [remarkToc],
		 *     }),
		 *   },
		 * });
		 * ```
		 *
		 * Learn more about the [official Markdown processors and how to choose one](https://docs.astro.build/en/guides/markdown-content/#choosing-a-markdown-processor) in the Markdown guide.
		 */
		processor?: MarkdownProcessor;
	};

	/**
	 * @docs
	 * @kind heading
	 * @name Internationalization options
	 * @type {object}
	 * @version 3.5.0
	 * @description
	 * Configures i18n routing and allows you to specify some customization options.
	 *
	 * See our guide for more information on [internationalization in Astro](https://docs.astro.build/en/guides/internationalization/).
	 */
	i18n?: {
		/**
		 * @docs
		 * @name i18n.locales
		 * @type {Locales}
		 * @version 3.5.0
		 * @description
		 * A list of all locales supported by the website. This is a required field.
		 *
		 * Languages can be listed either as individual codes (e.g. `['en', 'es', 'pt-br']`) or mapped to a shared `path` of codes (e.g. `{ path: "english", codes: ["en", "en-US"]}`). These codes will be used to determine the URL structure of your deployed site.
		 *
		 * No particular language code format or syntax is enforced, but your project folders containing your content files must match exactly the `locales` items in the list. In the case of multiple `codes` pointing to a custom URL path prefix, store your content files in a folder with the same name as the `path` configured.
		 */
		locales: [TLocales] extends [never] ? Locales : TLocales;

		/**
		 * @docs
		 * @name i18n.defaultLocale
		 * @type {string}
		 * @version 3.5.0
		 * @description
		 * The default locale of your website/application, that is one of the specified `locales`. This is a required field.
		 *
		 * No particular language format or syntax is enforced, but we suggest using lowercase and hyphens as needed (e.g. "es", "pt-br") for greatest compatibility.
		 */
		defaultLocale: [TLocales] extends [never] ? string : NormalizeLocales<NoInfer<TLocales>>;

		/**
		 * @docs
		 * @name i18n.fallback
		 * @type {Record<string, string>}
		 * @version 3.5.0
		 * @description
		 * The fallback strategy when navigating to pages that do not exist (e.g. a translated page has not been created).
		 *
		 * Use this object to declare a fallback `locale` route for each language you support. If no fallback is specified, then unavailable pages will return a 404.
		 *
		 * The following example configures your content fallback strategy to redirect unavailable pages in `/pt-br/` to their `es` version, and unavailable pages in `/fr/` to their `en` version. Unavailable `/es/` pages will return a 404.
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   i18n: {
		 *     defaultLocale: "en",
		 *     locales: ["en", "fr", "pt-br", "es"],
		 *     fallback: {
		 *       "pt-br": "es",
		 *       fr: "en"
		 *     }
		 *   }
		 * });
		 * ```
		 */
		fallback?: [TLocales] extends [never]
			? Record<string, string>
			: {
					[Locale in NormalizeLocales<NoInfer<TLocales>>]?: Exclude<
						NormalizeLocales<NoInfer<TLocales>>,
						Locale
					>;
				};

		/**
		 * @docs
		 * @name i18n.routing
		 * @type {object | "manual"}
		 * @default `object`
		 * @version 3.7.0
		 * @description
		 * Controls the routing strategy to determine your site URLs. Set this based on your folder/URL path configuration for your default language.
		 *
		 * The following example configures the routing strategy:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   i18n: {
		 *     defaultLocale: "en",
		 *     locales: ["en", "fr"],
		 *     routing: {
		 *       prefixDefaultLocale: false,
		 *       redirectToDefaultLocale: true,
		 *       fallbackType: "redirect",
		 *     }
		 *   }
		 * });
		 * ```
		 *
		 * Since 4.6.0, this option can also be set to `manual`. When this routing strategy is enabled, Astro will **disable** its i18n middleware and no other `routing` options (e.g. `prefixDefaultLocale`) may be configured. You will be responsible for writing your own routing logic, or executing Astro's i18n middleware manually alongside your own.
		 *
		 * The following example sets the routing strategy to `manual`:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   i18n: {
		 *     defaultLocale: "en",
		 *     locales: ["en", "fr"],
		 *     routing: "manual"
		 *   }
		 * });
		 * ```
		 *
		 */
		routing?:
			| {
					/**
					 * @docs
					 * @name i18n.routing.prefixDefaultLocale
					 * @kind h4
					 * @type {boolean}
					 * @default `false`
					 * @version 3.7.0
					 * @description
					 * Whether to display a language prefix for the default locale.
					 *
					 * When `false`, only non-default languages display a language prefix.
					 * The `defaultLocale` will not show a language prefix and content files do not exist in a localized folder.
					 * URLs will be of the form `example.com/[locale]/content/` for all non-default languages, but `example.com/content/` for the default locale.
					 *
					 * When `true`, all URLs will display a language prefix.
					 * URLs will be of the form `example.com/[locale]/content/` for every route, including the default language.
					 * Localized folders are used for every language, including the default.
					 *
					 * The following example displays a language prefix for all languages:
					 *
					 * ```js
					 * // astro.config.mjs
					 * import { defineConfig } from 'astro/config';
					 *
					 * export default defineConfig({
					 *   i18n: {
					 *     defaultLocale: "en",
					 *     locales: ["en", "fr", "pt-br", "es"],
					 *     routing: {
					 *       prefixDefaultLocale: true,
					 *     }
					 *   }
					 * });
					 * ```
					 */
					prefixDefaultLocale?: boolean;

					/**
					 * @docs
					 * @name i18n.routing.redirectToDefaultLocale
					 * @kind h4
					 * @type {boolean}
					 * @default `false`
					 * @version 4.2.0
					 * @description
					 * Configures whether the home URL (`/`) generated by `src/pages/index.astro` will redirect to `/[defaultLocale]` when `prefixDefaultLocale: true` is set.
					 *
					 * Set `redirectToDefaultLocale: true` to enable this automatic redirection at the root of your site:
					 *
					 * ```js
					 * // astro.config.mjs
					 * import { defineConfig } from 'astro/config';
					 *
					 * export default defineConfig({
					 *   i18n:{
					 *     defaultLocale: "en",
					 *     locales: ["en", "fr"],
					 *     routing: {
					 *       prefixDefaultLocale: true,
					 *       redirectToDefaultLocale: true
					 *     }
					 *   }
					 * });
					 * ```
					 * */
					redirectToDefaultLocale?: boolean;

					/**
					 * @docs
					 * @name i18n.routing.fallbackType
					 * @kind h4
					 * @type {"redirect" | "rewrite"}
					 * @default `"redirect"`
					 * @version 4.15.0
					 * @description
					 * Controls whether to [redirect](https://docs.astro.build/en/guides/routing/#redirects) to the fallback page, or to [rewrite](https://docs.astro.build/en/guides/routing/#rewrites) the fallback page's content in place, when [`i18n.fallback`](https://docs.astro.build/en/reference/configuration-reference/#i18nfallback) is configured to avoid showing a 404 page for missing page routes.
					 *
					 * By default, Astro's i18n routing creates pages that redirect your visitors to a new destination based on your fallback configuration. The browser will refresh and show the destination address in the URL bar.
					 *
					 * When `i18n.routing.fallbackType: "rewrite"` is configured, Astro will create pages that render the contents of the fallback page on the original, requested URL.
					 *
					 * With the following configuration, if you have the file `src/pages/en/about.astro` but not `src/pages/fr/about.astro`, the `astro build` command will generate `dist/fr/about.html` with the same content as the `dist/en/about.html` page.
					 * Your site visitor will see the English version of the page at `https://example.com/fr/about/` and will not be redirected.
					 *
					 * ```js
					 * // astro.config.mjs
					 * import { defineConfig } from 'astro/config';
					 *
					 * export default defineConfig({
					 *   i18n: {
					 *     defaultLocale: "en",
					 *     locales: ["en", "fr"],
					 *     routing: {
					 *       prefixDefaultLocale: false,
					 *       fallbackType: "rewrite",
					 *     },
					 *     fallback: {
					 *       fr: "en",
					 *     }
					 *   },
					 * });
					 * ```
					 */
					fallbackType?: 'redirect' | 'rewrite';
			  }
			| 'manual';

		/**
		 * @docs
		 * @name i18n.domains
		 * @type {Record<string, string> }
		 * @default `{}`
		 * @version 4.3.0
		 * @description
		 * Configures the URL pattern of one or more supported languages to use a custom domain (or sub-domain).
		 *
		 * When a locale is mapped to a domain, a `/[locale]/` path prefix will not be used.
		 * However, localized folders within `src/pages/` are still required, including for your configured `defaultLocale`.
		 *
		 * Any other locale not configured will default to a localized path-based URL according to your `prefixDefaultLocale` strategy (e.g. `https://example.com/[locale]/blog`).
		 *
		 * The following example maps the `fr` and `es` locales to their own domains:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 * import node from '@astrojs/node';
		 *
		 * export default defineConfig({
		 *   site: "https://example.com",
		 *   output: "server", // required, with no prerendered pages
		 *   adapter: node({
		 *     mode: 'standalone',
		 *   }),
		 *   i18n: {
		 *     defaultLocale: "en",
		 *     locales: ["en", "fr", "pt-br", "es"],
		 *     routing: {
		 *       prefixDefaultLocale: false,
		 *     },
		 *     domains: {
		 *       fr: "https://fr.example.com",
		 *       es: "https://example.es"
		 *     }
		 *   },
		 * });
		 * ```
		 *
		 * Both page routes built and URLs returned by the `astro:i18n` helper functions [`getAbsoluteLocaleUrl()`](https://docs.astro.build/en/reference/modules/astro-i18n/#getabsolutelocaleurl) and [`getAbsoluteLocaleUrlList()`](https://docs.astro.build/en/reference/modules/astro-i18n/#getabsolutelocaleurllist) will use the options set in `i18n.domains`.
		 *
		 * See the [internationalization guide](https://docs.astro.build/en/guides/internationalization/#domains) for more details, including the limitations of this feature.
		 */
		domains?: [TLocales] extends [never]
			? Record<string, string>
			: Partial<Record<NormalizeLocales<NoInfer<TLocales>>, string>>;
	};

	/**
	 * @docs
	 * @kind heading
	 * @name Environment variables options
	 * @type {object}
	 * @default `{}`
	 * @version 5.0.0
	 * @description
	 * Configures type-safe environment variables.
	 *
	 * See our guide for more information on [environment variables in Astro](https://docs.astro.build/en/guides/environment-variables/).
	 */
	env?: {
		/**
		 * @docs
		 * @name env.schema
		 * @type {EnvSchema}
		 * @default `{}`
		 * @version 5.0.0
		 * @description
		 * Defines environment variables to be enforced by Zod validation and for which TypeScript support (e.g. autocompletion, type-safety) is available. Each key corresponds to the variable name and the value to the data type and validations [defined with `envField`](https://docs.astro.build/en/reference/modules/astro-config/#envfield).
		 *
		 * Four data types are supported: string, number, enumeration, and boolean. Each type requires a `context` (client or server), an `access` level (public or secret), and additional validations, such as a `default` value and an indication of whether the variable is `optional` (defaults to `false`).
		 *
		 * The following example defines three environment variables:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig, envField } from "astro/config"
		 *
		 * export default defineConfig({
		 *   env: {
		 *     schema: {
		 *       API_URL: envField.string({ context: "client", access: "public", optional: true }),
		 *       PORT: envField.number({ context: "server", access: "public", default: 4321 }),
		 *       API_SECRET: envField.string({ context: "server", access: "secret" }),
		 *     }
		 *   }
		 * });
		 * ```
		 */
		schema?: EnvSchema;

		/**
		 * @docs
		 * @name env.validateSecrets
		 * @type {boolean}
		 * @default `false`
		 * @version 5.0.0
		 * @description
		 * Whether to validate secrets on the server when starting the dev server or running a build.
		 *
		 * By default, only public variables are validated on the server when starting the dev server or a build, and private variables are validated at runtime only. If enabled, private variables will also be checked on start. This is useful in some continuous integration (CI) pipelines to make sure all your secrets are correctly set before deploying.
		 *
		 * The following example validates secrets on start:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig, envField } from "astro/config"
		 *
		 * export default defineConfig({
		 *   env: {
		 *     schema: {
		 *       // ...
		 *     },
		 *     validateSecrets: true
		 *   }
		 * });
		 * ```
		 */
		validateSecrets?: boolean;
	};

	/**
	 * @docs
	 * @kind heading
	 * @name Fonts options
	 * @type {Array<FontFamily>}
	 * @default `[]`
	 * @version 6.0.0
	 * @description
	 * Configures fonts and allows you to specify some customization options on a per-font basis.
	 *
	 * See our guide for more information on [using custom fonts in Astro](https://docs.astro.build/en/guides/fonts/).
	 */
	fonts?: [TFontProviders] extends [never]
		? Array<FontFamily>
		: {
				[K in keyof TFontProviders]: FontFamily<TFontProviders[K]>;
			};

	/**
	 * @docs
	 * @name font.provider
	 * @type {FontProvider}
	 * @version 6.0.0
	 * @description
	 * The source of your font files. You can use a [built-in provider](https://docs.astro.build/en/reference/font-provider-reference/#built-in-providers) or write your own [custom provider](https://docs.astro.build/en/reference/font-provider-reference/#building-a-font-provider):
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig, fontProviders } from "astro/config";
	 *
	 * export default defineConfig({
	 *   fonts: [{
	 *     provider: fontProviders.google(),
	 *     name: "Roboto",
	 *     cssVariable: "--font-roboto"
	 *   }]
	 * });
	 * ```
	 */

	/**
	 * @docs
	 * @name font.name
	 * @type {string}
	 * @version 6.0.0
	 * @description
	 * The font family name, as identified by your font provider:
	 *
	 * ```js
	 * name: "Roboto"
	 * ```
	 */

	/**
	 * @docs
	 * @name font.cssVariable
	 * @type {string}
	 * @version 6.0.0
	 * @description
	 * A valid [ident](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/ident) of your choosing in the form of a CSS variable (i.e. starting with `--`):
	 *
	 * ```js
	 * cssVariable: "--font-roboto"
	 * ```
	 */

	/**
	 * @docs
	 * @name font.fallbacks
	 * @type {string[]}
	 * @default `["sans-serif"]`
	 * @version 6.0.0
	 * @description
	 * An array of fonts to use when your chosen font is unavailable, or loading. The browser uses the first available font, in the order listed:
	 *
	 * ```js
	 * fallbacks: ["CustomFont", "serif"]
	 * ```
	 *
	 * To disable fallback fonts completely, configure an empty array:
	 *
	 * ```js
	 * fallbacks: []
	 * ```
	 *
	 * Specify at least a [generic family name](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/font-family#generic-name) matching the intended appearance of your font. Astro will then attempt to generate [optimized fallbacks](https://developer.chrome.com/blog/font-fallbacks) using font metrics. To disable this optimization, set `optimizedFallbacks` to false.
	 */

	/**
	 * @docs
	 * @name font.optimizedFallbacks
	 * @type {boolean}
	 * @default `true`
	 * @version 6.0.0
	 * @description
	 * Whether to enable Astro's default optimization when generating fallback fonts. You can disable this default optimization to have full control over how [`fallbacks`](https://docs.astro.build/en/reference/configuration-reference/#fontfallbacks) are generated:
	 *
	 * ```js
	 * optimizedFallbacks: false
	 * ```
	 */

	/**
	 * @docs
	 * @name font.weights
	 * @type {Array<number | string>}
	 * @default `[400]`
	 * @version 6.0.0
	 * @description
	 * An array of [font weights](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/font-weight). If no value is specified in your configuration, only weight `400` is included by default to prevent unnecessary downloads. You will need to include this property to access any other font weights:
	 *
	 * ```js
	 * weights: [200, "400", "bold"]
	 * ```
	 *
	 * If the associated font is a [variable font](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Fonts/Variable_fonts), you can specify a range of weights:
	 *
	 * ```js
	 * weights: ["100 900"]
	 * ```
	 */

	/**
	 * @docs
	 * @name font.styles
	 * @type {Array<"normal" | "italic" | "oblique">}
	 * @default `["normal", "italic"]`
	 * @version 6.0.0
	 * @description
	 * An array of [font styles](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/font-style):
	 *
	 * ```js
	 * styles: ["normal", "oblique"]
	 * ```
	 */

	/**
	 * @docs
	 * @name font.subsets
	 * @type {string[]}
	 * @default `["latin"]`
	 * @version 6.0.0
	 * @description
	 * Defines a list of [font subsets](https://knaap.dev/posts/font-subsetting/) to preload.
	 *
	 * The following example preloads the Latin subset:
	 *
	 * ```js
	 * subsets: ["latin"]
	 * ```
	 */

	/**
	 * @docs
	 * @name font.formats
	 * @type {Array<"woff2" | "woff" | "otf" | "ttf" | "eot">}
	 * @default `["woff2"]`
	 * @version 6.0.0
	 * @description
	 * An array of [font formats](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@font-face/src#font_formats):
	 *
	 * ```js
	 * formats: ["woff2", "woff"]
	 * ```
	 */

	/**
	 * @docs
	 * @name font.options
	 * @type {Record<string, any>}
	 * @version 6.0.0
	 * @description
	 * Passes settings specific to the font provider. It is typed automatically based on the font family [provider](https://docs.astro.build/en/reference/configuration-reference/#fontprovider):
	 *
	 * ```js
	 * options: {
	 *   experimental: {
	 *     glyphs: ["a"]
	 *   }
	 * }
	 * ```
	 */

	/**
	 * @docs
	 * @name font.display
	 * @type {"auto" | "block" | "swap" | "fallback" | "optional"}
	 * @default `"swap"`
	 * @version 6.0.0
	 * @description
	 * Defines [how a font displays](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@font-face/font-display) based on when it is downloaded and ready for use:
	 *
	 * ```js
	 * display: "block"
	 * ```
	 */

	/**
	 * @docs
	 * @name font.unicodeRange
	 * @type {string[]}
	 * @default `undefined`
	 * @version 6.0.0
	 * @description
	 * Determines when a font must be downloaded and used based on a specific [range of unicode characters](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@font-face/unicode-range). If a character on the page matches the configured range, the browser will download the font and all characters will be available for use on the page. To configure a subset of characters preloaded for a single font, see the [subsets](https://docs.astro.build/en/reference/configuration-reference/#fontsubsets) property instead.
	 *
	 * This can be useful for localization to avoid unnecessary font downloads when a specific part of your website uses a different alphabet and will be displayed with a separate font. For example, a website that offers both English and Japanese versions can prevent the browser from downloading the Japanese font on English versions of the page that do not contain any of the Japanese characters provided in `unicodeRange`.
	 *
	 * The following example only downloads the font for pages that use an ampersand:
	 *
	 * ```js
	 * unicodeRange: ["U+26"]
	 * ```
	 */

	/**
	 * @docs
	 * @name font.stretch
	 * @type {string}
	 * @default `undefined`
	 * @version 6.0.0
	 * @description
	 * A [font stretch](https://developer.mozilla.org/en-US/docs/Web/CSS/@font-face/font-stretch):
	 *
	 * ```js
	 * stretch: "condensed"
	 * ```
	 */

	/**
	 * @docs
	 * @name font.featureSettings
	 * @type {string}
	 * @default `undefined`
	 * @version 6.0.0
	 * @description
	 * Controls the [typographic font features](https://developer.mozilla.org/en-US/docs/Web/CSS/@font-face/font-feature-settings) (e.g. ligatures, small caps, or swashes):
	 *
	 * ```js
	 * featureSettings: "'smcp' 2"
	 * ```
	 */

	/**
	 * @docs
	 * @name font.variationSettings
	 * @type {string}
	 * @default `undefined`
	 * @version 6.0.0
	 * @description
	 * Sets the font [variation settings](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@font-face/font-variation-settings):
	 *
	 * ```js
	 * variationSettings: "'xhgt' 0.7"
	 * ```
	 */

	/**
	 * @docs
	 * @kind heading
	 * @name Logger options
	 * @type {LoggerHandlerConfig}
	 * @version 7.0.0
	 * @description
	 * Configures how Astro logs messages during development and production.
	 *
	 * By default, Astro uses a built-in logger that outputs human-friendly logs to the console. You can customize this behavior by providing [your own logger handler](https://docs.astro.build/en/reference/logger-reference/#custom-loggers) or by using one of the [built-in log handlers](https://docs.astro.build/en/reference/logger-reference/#built-in-loggers):
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig, logHandlers } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   logger: logHandlers.json({ level: 'info' })
	 * });
	 * ```
	 *
	 * See [the logger API reference](https://docs.astro.build/en/reference/logger-reference/) for more information.
	 */
	logger?: LoggerHandlerConfig;

	/**
	 * @docs
	 * @name logger.entrypoint
	 * @type {string | URL}
	 * @version 7.0.0
	 * @description
	 * The entrypoint for the [logger implementation](https://docs.astro.build/en/reference/logger-reference/#the-logger-implementation).
	 * This can be an npm package, a path relative to your project root, or a `URL` pointing to a file in your project:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   logger: {
	 *     entrypoint: "@org/astro-logger",
	 *   }
	 * });
	 * ```
	 *
	 * The logger entrypoint must be a JavaScript file. TypeScript is not supported. If Astro fails to load the implementation, it falls back to its default logger.
	 */

	/**
	 * @docs
	 * @name logger.config
	 * @type {Record<string, unknown> | undefined}
	 * @version 7.0.0
	 * @default `{}`
	 * @description
	 * Passes options to the log handler. The options depend on the configured logger.
	 *
	 * The following example only logs errors:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   logger: {
	 *     entrypoint: "@org/astro-logger",
	 *     config: {
	 *      level: "error"
	 *     }
	 *   }
	 * });
	 * ```
	 */

	/**
	 * @docs
	 * @kind heading
	 * @name Security options
	 * @type {object}
	 * @version 4.9.0
	 * @description
	 * Enables security measures for an Astro website.
	 *
	 * These features only exist for pages rendered on demand (SSR) using `server` mode or pages that opt out of prerendering in `static` mode.
	 *
	 * By default, Astro checks browser request metadata to ensure that form submissions to on-demand rendered pages come from the same origin. To disable this behavior set `checkOrigin` to `false`:
	 *
	 * ```js
	 * // astro.config.mjs
	 * import { defineConfig } from 'astro/config';
	 *
	 * export default defineConfig({
	 *   output: "server",
	 *   security: {
	 *     checkOrigin: false
	 *   }
	 * });
	 * ```
	 */
	security?: {
		/**
		 * @docs
		 * @name security.checkOrigin
		 * @type {boolean}
		 * @default `true`
		 * @version 4.9.0
		 * @description
		 * Provides [Cross-Site Request Forgery (CSRF)](https://developer.mozilla.org/en-US/docs/Web/Security/Attacks/CSRF) protection by checking the header sent by browsers against the `Request` URL. This uses the `Sec-Fetch-Site` header for modern browsers and falls back to the `Origin` header when unavailable.
		 *
		 * The check is executed only for pages rendered on demand, and only for unsafe requests such as `POST`, `PATCH`, `DELETE`, and `PUT` with no `content-type` header or one of the following values: `'application/x-www-form-urlencoded'`, `'multipart/form-data'`, `'text/plain'`.
		 *
		 * If the request is identified as cross-origin, Astro will return a 403 status code and will not render the page.
		 */

		checkOrigin?: boolean;

		/**
		 * @docs
		 * @name security.allowedDomains
		 * @type {RemotePattern[]}
		 * @default `[]`
		 * @version 5.14.2
		 * @description
		 * Defines a list of permitted host patterns for incoming requests when using on-demand rendering. When configured, Astro will validate the `X-Forwarded-Host` header against these patterns for security. If the header doesn't match any allowed pattern, the header is ignored and the request's original host is used instead.
		 *
		 * This prevents host header injection attacks where malicious actors can manipulate the `Astro.url` value by sending crafted `X-Forwarded-Host` headers.
		 *
		 * Each pattern can specify `protocol`, `hostname`, and `port`. All three are validated together if provided. A pattern without a `protocol` allows `http` and `https`.
		 * A pattern without a `port` allows any port in the host, but `X-Forwarded-Port` is only trusted when it matches a pattern's `port`.
		 * The patterns support wildcards for flexible hostname matching:
		 *
		 * - `*.example.com` - matches exactly one subdomain level (e.g. `sub.example.com` but not `deep.sub.example.com`)
		 * - `**.example.com` - matches any subdomain depth (e.g. both `sub.example.com` and `deep.sub.example.com`)
		 *
		 * The following example allows any subdomain of `example.com` and the `staging.myapp.com` domain over HTTPS:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   security: {
		 *     allowedDomains: [
		 *       {
		 *         hostname: '**.example.com',
		 *         protocol: 'https'
		 *       },
		 *       {
		 *         hostname: 'staging.myapp.com',
		 *         protocol: 'https',
		 *         port: '443'
		 *       }
		 *     ]
		 *   }
		 * });
		 * ```
		 *
		 * In some specific contexts (e.g. applications behind trusted reverse proxies with dynamic domains), you may need to allow all domains. To do this, use an empty object:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   security: {
		 *     // Allow any domain - use this only when necessary
		 *     allowedDomains: [{}]
		 *   }
		 * });
		 * ```
		 *
		 * When not configured, `X-Forwarded-Host` headers are not trusted and will be ignored.
		 */
		allowedDomains?: Partial<RemotePattern>[];

		/**
		 * @docs
		 * @name security.actionBodySizeLimit
		 * @type {number}
		 * @default `1048576` (1 MB)
		 * @version 5.18.0
		 * @description
		 * Sets the maximum size in bytes allowed for action request bodies.
		 *
		 * By default, action request bodies are limited to 1 MB (1048576 bytes) to prevent abuse.
		 * You can increase this limit if your actions need to accept larger payloads, for example when handling file uploads.
		 *
		 * The following example raises the limit to 10 MB:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   security: {
		 *     actionBodySizeLimit: 10 * 1024 * 1024 // 10 MB
		 *   }
		 * });
		 * ```
		 */
		actionBodySizeLimit?: number;

		/**
		 * @docs
		 * @name security.serverIslandBodySizeLimit
		 * @type {number}
		 * @default `1048576` (1 MB)
		 * @version 6.0.0
		 * @description
		 * Sets the maximum size in bytes allowed for server island request bodies, which contain the encrypted props and slot HTML passed to the island component.
		 *
		 * By default, server island request bodies are limited to 1 MB (1048576 bytes) to prevent abuse.
		 * You can increase this limit if your server islands need to accept larger payloads.
		 *
		 * The following example raises the limit to 10 MB:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   security: {
		 *     serverIslandBodySizeLimit: 10 * 1024 * 1024 // 10 MB
		 *   }
		 * });
		 * ```
		 */
		serverIslandBodySizeLimit?: number;

		/**
		 * @docs
		 * @name security.csp
		 * @type {boolean | object}
		 * @default `false`
		 * @version 6.0.0
		 * @description
		 * Enables support for [Content Security Policy (CSP)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP) to help minimize certain types of security threats by controlling which resources a document is allowed to load. This provides additional protection against [cross-site scripting (XSS)](https://developer.mozilla.org/en-US/docs/Glossary/Cross-site_scripting) attacks.
		 *
		 * Enabling this feature adds additional security to Astro's handling of processed and bundled scripts and styles by default, and allows you to further configure these, and additional, content types.
		 *
		 * This feature comes with some limitations:
		 * - External scripts and external styles are not supported out of the box, but you can [provide your own hashes](https://docs.astro.build/en/reference/configuration-reference/#securitycspscriptdirectivehashes).
		 * - [Astro's view transitions](https://docs.astro.build/en/guides/view-transitions/) using the `<ClientRouter />` are not supported, but you can [consider migrating to the browser native View Transition API](https://events-3bg.pages.dev/jotter/astro-view-transitions/) instead if you are not using Astro's enhancements to the native View Transitions and Navigation APIs.
		 * - Shiki isn't currently supported. By design, Shiki functions use inline styles that cannot work with Astro CSP implementation. Consider [using `<Prism />`](https://docs.astro.build/en/guides/syntax-highlighting/#prism-) when your project requires both CSP and syntax highlighting.
		 * - When `'unsafe-inline'` is included as a resource in a directive, Astro will not emit hashes on that directive. Per the CSP spec, browsers ignore `'unsafe-inline'` when a hash or nonce is present in the same directive, so Astro suppresses hashes to preserve `'unsafe-inline'` behavior. Note that this reduces the security of that directive to the level of `'unsafe-inline'`.
		 *
		 * :::note
		 * Due to the nature of the Vite dev server, this feature isn't supported while working in `dev` mode. Instead, you can test this in your Astro project using `build` and `preview`.
		 * :::
		 *
		 * When enabled, Astro will add a `<meta>` element inside the `<head>` element of each page.
		 * This element will have the `http-equiv="content-security-policy"` attribute, and the `content` attribute will provide values for the `script-src` and `style-src` [directives](https://docs.astro.build/en/reference/configuration-reference/#securitycspdirectives) based on the script and styles used in the page.
		 *
		 * The following example shows the resulting `<meta>` element:
		 *
		 * ```html
		 * <head>
		 *   <meta
		 *     http-equiv="content-security-policy"
		 *     content="
		 *     script-src 'self' 'sha256-somehash';
		 *     style-src 'self' 'sha256-somehash';
		 *     "
		 *   >
		 * </head>
		 * ```
		 *
		 * You can further customize the `<meta>` element by enabling this feature with a configuration object that includes additional options.
		 */
		csp?:
			| boolean
			| {
					/**
					 * @docs
					 * @name security.csp.algorithm
					 * @kind h4
					 * @type {"SHA-256" | "SHA-384" | "SHA-512"}
					 * @default `'SHA-256'`
					 * @version 6.0.0
					 * @description
					 * The [hash function](https://developer.mozilla.org/en-US/docs/Glossary/Hash_function) to use when generating the hashes of the styles and scripts emitted by Astro.
					 *
					 * The following example uses SHA-512 to generate the hashes:
					 *
					 * ```js
					 * // astro.config.mjs
					 * import { defineConfig } from 'astro/config';
					 *
					 * export default defineConfig({
					 *   security: {
					 *     csp: {
					 *      algorithm: 'SHA-512'
					 *     }
					 *   }
					 * });
					 * ```
					 */
					algorithm?: CspAlgorithm;

					/**
					 * @docs
					 * @name security.csp.directives
					 * @kind h4
					 * @type {string[]}
					 * @default `[]`
					 * @version 6.0.0
					 * @description
					 * A list of [CSP directives](https://content-security-policy.com/#directive) (beyond `script-src` and `style-src` which are included by default) that defines valid sources for specific content types. These directives are added to all pages.
					 *
					 * The following example adds a `default-src` and an `img-src` directive:
					 *
					 * ```js
					 * // astro.config.mjs
					 * import { defineConfig } from 'astro/config';
					 *
					 * export default defineConfig({
					 *   security: {
					 *     csp: {
					 *       directives: [
					 *         "default-src 'self'",
					 *         "img-src 'self' https://images.cdn.example.com"
					 *       ]
					 *     }
					 *   }
					 * });
					 * ```
					 *
					 * After the build, the `<meta>` element will add your directives into the `content` value alongside Astro's default directives:
					 *
					 * ```html
					 * <meta
					 *   http-equiv="content-security-policy"
					 *   content="
					 *     default-src 'self';
					 *     img-src 'self' 'https://images.cdn.example.com';
					 *     script-src 'self' 'sha256-somehash';
					 *     style-src 'self' 'sha256-somehash';
					 *   "
					 * >
					 * ```
					 */
					directives?: CspDirective[];

					/**
					 * @docs
					 * @name security.csp.styleDirective
					 * @kind h4
					 * @type {CspStyleDirective}
					 * @version 6.0.0
					 * @description
					 * A configuration object that allows you to override the default sources for the `style-src` directive with the [`resources`](https://docs.astro.build/en/reference/configuration-reference/#securitycspstyledirectiveresources) property, or to provide additional [hashes](https://docs.astro.build/en/reference/configuration-reference/#securitycspstyledirectivehashes) to be rendered.
					 */
					styleDirective?: {
						/**
						 * @docs
						 * @name security.csp.styleDirective.hashes
						 * @kind h5
						 * @type {CspHashEntry[]}
						 * @default `[]`
						 * @version 6.0.0
						 * @description
						 * A list of additional hashes to be rendered.
						 *
						 * You must provide hashes that start with `sha384-`, `sha512-` or `sha256-`. Other values cause a validation error. These hashes are added to all pages.
						 *
						 * The following example adds three style hashes:
						 *
						 * ```js
						 * // astro.config.mjs
						 * import { defineConfig } from 'astro/config';
						 *
						 * export default defineConfig({
						 *   security: {
						 *     csp: {
						 *       styleDirective: {
						 *         hashes: [
						 *           "sha384-styleHash",
						 *           "sha512-styleHash",
						 *           "sha256-styleHash"
						 *         ]
						 *       }
						 *     }
						 *   }
						 * });
						 * ```
						 *
						 * After the build, the `<meta>` element will include your additional hashes in the `style-src` directives:
						 *
						 * ```html
						 * <meta
						 *   http-equiv="content-security-policy"
						 *   content="
						 *     style-src 'self' 'sha384-styleHash' 'sha512-styleHash' 'sha256-styleHash' 'sha256-generatedByAstro';
						 *   "
						 * >
						 * ```
						 *
						 * Since Astro v7.1, each entry can also be an object. This allows you to change the scope of the hash via the `kind` field, using one of the following values:
						 * - `"element"` to store the hash in the `style-src-elem` directive
						 * - `"attribute"` to store the hash in the `style-src-attr` directive
						 * - `"default"` to store the hash in the `style-src` directive
						 *
						 * A `"default"` hash is never added to `style-src-attr`. It applies either to `style-src` or to `style-src-elem` if you are using `kind: "element"`. Astro's generated hashes follow the same rule.
						 *
						 * The following example scopes a hash to `"element"`:
						 *
						 * ```js
						 * // astro.config.mjs
						 * import { defineConfig } from 'astro/config';
						 *
						 * export default defineConfig({
						 *   security: {
						 *     csp: {
						 *       styleDirective: {
						 *         hashes: [{ hash: "sha256-styleHash", kind: "element" }]
						 *       }
						 *     }
						 *   }
						 * });
						 * ```
						 *
						 * After the build, the `<meta>` element will include the hash in the `style-src-elem` directive instead of `style-src`:
						 *
						 * ```html
						 * <meta
						 *   http-equiv="content-security-policy"
						 *   content="
						 *     style-src 'self';
						 *     style-src-elem 'self' 'sha256-styleHash' 'sha256-generatedByAstro';
						 *   "
						 * >
						 * ```
						 */
						hashes?: CspHashEntry[];

						/**
						 * @docs
						 * @name security.csp.styleDirective.resources
						 * @kind h5
						 * @type {CspResourceEntry[]}
						 * @default `[]`
						 * @version 6.0.0
						 * @description
						 * A list of valid sources for `style-src` directives to override Astro's default sources. This list does not include `'self'` by default. Add `'self'` to this list if you wish to keep it. These resources are added to all pages.
						 *
						 * The following example sets two style sources:
						 *
						 * ```js
						 * // astro.config.mjs
						 * import { defineConfig } from 'astro/config';
						 *
						 * export default defineConfig({
						 *   security: {
						 *     csp: {
						 *       styleDirective: {
						 *         resources: [
						 *           "'self'",
						 *           "https://styles.cdn.example.com"
						 *         ]
						 *       }
						 *     }
						 *   }
						 * });
						 * ```
						 *
						 * After the build, the `<meta>` element will instead apply your sources to the `style-src` directives:
						 *
						 * ```html
						 * <head>
						 *   <meta
						 *     http-equiv="content-security-policy"
						 *     content="
						 *      style-src 'self' https://styles.cdn.example.com 'sha256-somehash';
						 *     "
						 *   >
						 * </head>
						 * ```
						 *
						 * Since Astro v7.1, each entry can also be an object. This allows you to change the scope of the source via the `kind` field, using one of the following values:
						 * - `"element"` to store the source in the `style-src-elem` directive
						 * - `"attribute"` to store the source in the `style-src-attr` directive
						 * - `"default"` to store the source in the `style-src` directive
						 *
						 * The `"attribute"` sources must be one of the following: `'none'`, `'unsafe-hashes'`, `'unsafe-inline'` or `'report-sample'`, and `'unsafe-hashes'` cannot be used with `"element"`. A common use case is to allow inline `style` attributes (e.g., from `define:vars` or Shiki) with `{ resource: "'unsafe-inline'", kind: "attribute" }`.
						 *
						 * Unlike a hash, a `"default"` source is never moved and remains only on `style-src`. When there is a mix of `"default"` resources and specific resources (e.g. `"element"` or `"attribute"`), Astro emits a warning.
						 *
						 * A  `"default"` source is not copied into more specific directives. In the following example, a `"default"` source and an `"element"` source render in different directives:
						 *
						 * ```js
						 * // astro.config.mjs
						 * import { defineConfig } from 'astro/config';
						 *
						 * export default defineConfig({
						 *   security: {
						 *     csp: {
						 *       styleDirective: {
						 *         resources: [
						 *           "https://styles.cdn.example.com",
						 *           { resource: "https://elements.cdn.example.com", kind: "element" }
						 *         ]
						 *       }
						 *     }
						 *   }
						 * });
						 * ```
						 *
						 * After the build, the `<meta>` element keeps `https://styles.cdn.example.com` on `style-src` only. This means that this value is not added to `style-src-elem` and does not apply to `<style>` and `<link>` elements (the generated hash, by contrast, does move there):
						 *
						 * ```html
						 * <meta
						 *   http-equiv="content-security-policy"
						 *   content="
						 *     style-src https://styles.cdn.example.com;
						 *     style-src-elem https://elements.cdn.example.com 'sha256-generatedByAstro';
						 *   "
						 * >
						 * ```
						 *
						 * When resources are inserted multiple times or from multiple sources (e.g. defined in your `csp` config and added using [the CSP runtime API](/en/reference/api-reference/#csp)), Astro will merge and deduplicate all resources to create your `<meta>` element.
						 */
						resources?: CspResourceEntry[];
					};

					/**
					 * @docs
					 * @name security.csp.scriptDirective
					 * @kind h4
					 * @type {CspScriptDirective}
					 * @version 6.0.0
					 * @description
					 * A configuration object that allows you to override the default sources for the `script-src` directive with the [`resources`](https://docs.astro.build/en/reference/configuration-reference/#securitycspscriptdirectiveresources) property, or to provide additional [hashes](https://docs.astro.build/en/reference/configuration-reference/#securitycspscriptdirectivehashes) to be rendered.
					 */
					scriptDirective?: {
						/**
						 * @docs
						 * @name security.csp.scriptDirective.hashes
						 * @kind h5
						 * @type {CspHashEntry[]}
						 * @default `[]`
						 * @version 6.0.0
						 * @description
						 * A list of additional hashes to be rendered.
						 *
						 * You must provide hashes that start with `sha384-`, `sha512-` or `sha256-`. Other values cause a validation error. These hashes are added to all pages.
						 *
						 * The following example adds three script hashes:
						 *
						 * ```js
						 * // astro.config.mjs
						 * import { defineConfig } from 'astro/config';
						 *
						 * export default defineConfig({
						 *   security: {
						 *     csp: {
						 *       scriptDirective: {
						 *         hashes: [
						 *           "sha384-scriptHash",
						 *           "sha512-scriptHash",
						 *           "sha256-scriptHash"
						 *         ]
						 *       }
						 *     }
						 *   }
						 * });
						 * ```
						 *
						 * After the build, the `<meta>` element will include your additional hashes in the `script-src` directives:
						 *
						 * ```html
						 * <meta
						 *   http-equiv="content-security-policy"
						 *   content="
						 *     script-src 'self' 'sha384-scriptHash' 'sha512-scriptHash' 'sha256-scriptHash' 'sha256-generatedByAstro';
						 *   "
						 * >
						 * ```
						 *
						 * Since Astro v7.1, each entry can also be an object. This allows you to change the scope of the hash via the `kind` field, using one of the following values:
						 * - `"element"` to store the hash in the `script-src-elem` directive
						 * - `"attribute"` to store the hash in the `script-src-attr` directive
						 * - `"default"` to store the hash in the `script-src` directive
						 *
						 * A `"default"` hash is never added to `script-src-attr`. It applies either to `script-src` or to `script-src-elem` if you are using `kind: "element"`. Astro's generated hashes follow the same rule.
						 *
						 * The following example scopes a hash to `"element"`:
						 *
						 * ```js
						 * // astro.config.mjs
						 * import { defineConfig } from 'astro/config';
						 *
						 * export default defineConfig({
						 *   security: {
						 *     csp: {
						 *       scriptDirective: {
						 *         hashes: [{ hash: "sha256-scriptHash", kind: "element" }]
						 *       }
						 *     }
						 *   }
						 * });
						 * ```
						 *
						 * After the build, the `<meta>` element will include the hash in the `script-src-elem` directive instead of `script-src`:
						 *
						 * ```html
						 * <meta
						 *   http-equiv="content-security-policy"
						 *   content="
						 *     script-src 'self';
						 *     script-src-elem 'self' 'sha256-scriptHash' 'sha256-generatedByAstro';
						 *   "
						 * >
						 * ```
						 */
						hashes?: CspHashEntry[];

						/**
						 * @docs
						 * @name security.csp.scriptDirective.resources
						 * @kind h5
						 * @type {CspResourceEntry[]}
						 * @default `[]`
						 * @version 6.0.0
						 * @description
						 * A list of valid sources for the `script-src` directives to override Astro's default sources. This list does not include `'self'` by default. Add `'self'` to this list if you wish to keep it. These resources are added to all pages.
						 *
						 * The following example sets two script sources:
						 *
						 * ```js
						 * // astro.config.mjs
						 * import { defineConfig } from 'astro/config';
						 *
						 * export default defineConfig({
						 *   security: {
						 *     csp: {
						 *       scriptDirective: {
						 *         resources: [
						 *           "'self'", "https://cdn.example.com"
						 *         ]
						 *       }
						 *     }
						 *   }
						 * });
						 * ```
						 *
						 * After the build, the `<meta>` element will instead apply your sources to the `script-src` directives:
						 *
						 * ```html
						 * <head>
						 *   <meta
						 *     http-equiv="content-security-policy"
						 *     content="
						 *      script-src 'self' https://cdn.example.com 'sha256-somehash';
						 *     "
						 *   >
						 * </head>
						 * ```
						 *
						 * Since Astro v7.1, each entry can also be an object. This allows you to change the scope of the source via the `kind` field, using one of the following values:
						 * - `"element"` to store the source in the `script-src-elem` directive
						 * - `"attribute"` to store the source in the `script-src-attr` directive
						 * - `"default"` to store the source in the `script-src` directive
						 *
						 * The `"attribute"` sources must be one of the following: `'none'`, `'unsafe-hashes'`, `'unsafe-inline'` or `'report-sample'`. You cannot use `'unsafe-hashes'` with `"element"`.
						 *
						 * Unlike a hash, a `"default"` source is never moved and stays on `script-src` only. This does not apply where you also scope `"element"` or `"attribute"` sources, since browsers do not fall back. Astro warns when this happens. Add it to the more specific directive as well, if necessary.
						 *
						 * A  `"default"` source is not copied into more specific directives. In the following example, a `"default"` source and an `"element"` source render in different directives:
						 *
						 * ```js
						 * // astro.config.mjs
						 * import { defineConfig } from 'astro/config';
						 *
						 * export default defineConfig({
						 *   security: {
						 *     csp: {
						 *       scriptDirective: {
						 *         resources: [
						 *           "https://cdn.example.com",
						 *           { resource: "https://elements.cdn.example.com", kind: "element" }
						 *         ]
						 *       }
						 *     }
						 *   }
						 * });
						 * ```
						 *
						 * After the build, the `<meta>` element keeps `https://cdn.example.com` on `script-src` only. This means that this value is not added to `script-src-elem` and does not apply to `<script>` elements (the generated hash, by contrast, does move there):
						 *
						 * ```html
						 * <meta
						 *   http-equiv="content-security-policy"
						 *   content="
						 *     script-src https://cdn.example.com;
						 *     script-src-elem https://elements.cdn.example.com 'sha256-generatedByAstro';
						 *   "
						 * >
						 * ```
						 *
						 * When resources are inserted multiple times or from multiple sources (e.g. defined in your `csp` config and added using [the CSP runtime API](/en/reference/api-reference/#csp)), Astro will merge and deduplicate all resources to create your `<meta>` element.
						 */
						resources?: CspResourceEntry[];

						/**
						 * @docs
						 * @name security.csp.scriptDirective.strictDynamic
						 * @kind h5
						 * @type {boolean}
						 * @default `false`
						 * @version 6.0.0
						 * @description
						 * Enables [the `strict-dynamic` keyword](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP#the_strict-dynamic_keyword) to support the dynamic injection of scripts.
						 *
						 * The following example enables the `strict-dynamic` keyword:
						 *
						 * ```js
						 * // astro.config.mjs
						 * import { defineConfig } from 'astro/config';
						 *
						 * export default defineConfig({
						 *   security: {
						 *     csp: {
						 *       scriptDirective: {
						 *         strictDynamic: true
						 *       }
						 *     }
						 *   }
						 * });
						 * ```
						 *
						 * This applies to `script-src`. When you also scope `script` resources or hashes to `script-src-elem` (using `kind: "element"`), `strict-dynamic` is inherited by `script-src-elem` so that dynamically injected `<script>` elements continue to work.
						 *
						 * Because browsers ignore `'self'` under `'strict-dynamic'`, Astro adds the hash of every script it bundles to `script-src` and renders a `<script type="importmap">` in the `<head>` that lists each script's [`integrity`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/script/type/importmap#integrity_metadata_map). This lets bundled scripts, the modules they import, and hydrated islands load. It requires browsers that support import map integrity metadata (Chrome 127, Firefox 138, Safari 18).
						 */
						strictDynamic?: boolean;
					};
			  };
	};

	/**
	 * @docs
	 * @kind heading
	 * @name Server islands options
	 * @type {object}
	 * @version 7.5.0
	 * @description
	 * Configures how Astro serves [server islands](https://docs.astro.build/en/guides/server-islands/).
	 */
	serverIslands?: {
		/**
		 * @docs
		 * @name serverIslands.routePrefix
		 * @type {string}
		 * @default `'/_server-islands/'`
		 * @description
		 * The URL path prefix used for server island requests. It must start and end with `/` and contain at least one path segment.
		 *
		 * By default, Astro serves server islands at URLs such as `/_server-islands/Avatar`. Set a custom prefix when your server or hosting platform routes requests by path to several apps on the same domain. A prefix unique to each app allows server island requests to reach the app that rendered the page.
		 *
		 * The following example loads server islands from URLs starting with `/app1/_internal-islands/`:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   serverIslands: {
		 *     routePrefix: '/app1/_internal-islands/',
		 *   },
		 * });
		 * ```
		 */
		routePrefix?: string;
	};

	/**
	 * @docs
	 * @kind heading
	 * @name legacy
	 * @description
	 * To help some users migrate between versions of Astro, we occasionally introduce `legacy` flags.
	 *
	 * These flags allow you to opt in to some deprecated or otherwise outdated behavior of Astro
	 * in the latest version, so that you can continue to upgrade and take advantage of new Astro releases until you are able to fully update your project code.
	 */
	legacy?: {
		/**
		 * @docs
		 * @name legacy.collectionsBackwardsCompat
		 * @type {boolean}
		 * @default `false`
		 * @version 6.0.0
		 * @description
		 * Provides temporary backwards compatibility for projects unable to migrate to the Content Layer API introduced in v5.0.
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from "astro/config";
		 *
		 * export default defineConfig({
		 *   legacy: {
		 *     collectionsBackwardsCompat: true,
		 *   },
		 * });
		 * ```
		 *
		 * When enabled, this preserves the following legacy v4 content collections features:
		 *
		 * - Allows legacy config file location: `src/content/config.ts`
		 * - Allows collections without explicit loaders (automatically wraps with glob loader)
		 * - Supports `type: 'content'` and `type: 'data'` without loaders
		 * - Preserves legacy entry API: `entry.slug` and `entry.render()`
		 * - Uses path-based entry IDs instead of slug-based IDs
		 *
		 * This is a temporary migration helper. Migrate collections to the Content Layer API, then disable this flag.
		 */
		collectionsBackwardsCompat?: boolean;
	};

	/**
	 *
	 * @kind heading
	 * @name Experimental Flags
	 * @description
	 * Astro offers experimental flags to give users early access to new features.
	 * These flags are not guaranteed to be stable.
	 */
	experimental?: {
		/**
		 *
		 * @name experimental.clientPrerender
		 * @type {boolean}
		 * @default `false`
		 * @version 4.2.0
		 * @description
		 * Enables pre-rendering your prefetched pages on the client in supported browsers.
		 *
		 * This feature uses the experimental [Speculation Rules Web API](https://developer.mozilla.org/en-US/docs/Web/API/Speculation_Rules_API) and enhances the default `prefetch` behavior globally to prerender links on the client.
		 * You may wish to review the [possible risks when prerendering on the client](https://developer.mozilla.org/en-US/docs/Web/API/Speculation_Rules_API#unsafe_prefetching) before enabling this feature.
		 *
		 * Enable client side prerendering in your `astro.config.mjs` along with any desired `prefetch` configuration options:
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   prefetch: {
		 *     prefetchAll: true,
		 *     defaultStrategy: 'viewport',
		 *   },
		 *   experimental: {
		 *     clientPrerender: true,
		 *   },
		 * });
		 * ```
		 *
		 * Continue to use the `data-astro-prefetch` attribute on any `<a />` link on your site to opt in to prefetching.
		 * Instead of appending a `<link>` tag to the head of the document or fetching the page with JavaScript, a `<script>` tag will be appended with the corresponding speculation rules.
		 *
		 * Client side prerendering requires browser support. If the Speculation Rules API is not supported, `prefetch` will fall back to the supported strategy.
		 *
		 * See the [Prefetch Guide](https://docs.astro.build/en/guides/prefetch/) for more `prefetch` options and usage.
		 */
		clientPrerender?: boolean;

		/**
		 *
		 * @name experimental.contentIntellisense
		 * @type {boolean}
		 * @default `false`
		 * @version 5.x
		 * @description
		 *
		 * Enables Intellisense features (e.g. code completion, quick hints) for your content collection entries in compatible editors.
		 *
		 * When enabled, this feature will generate and add JSON schemas to the `.astro` directory in your project. These files can be used by the Astro language server to provide Intellisense inside content files (`.md`, `.mdx`, `.mdoc`).
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   experimental: {
		 *     contentIntellisense: true,
		 *   },
		 * });
		 * ```
		 *
		 * To use this feature with the Astro VS Code extension, you must also enable the `astro.content-intellisense` option in your VS Code settings. For editors using the Astro language server directly, pass the `contentIntellisense: true` initialization parameter to enable this feature.
		 */
		contentIntellisense?: boolean;

		/**
		 * @name experimental.chromeDevtoolsWorkspace
		 * @type {boolean}
		 * @default `false`
		 * @version 5.13
		 * @description
		 *
		 * Enables Chrome DevTools workspace integration for the Astro dev server.
		 *
		 * When enabled, the dev server will automatically configure a [Chrome DevTools workspace](https://developer.chrome.com/docs/devtools/workspaces) for your project,
		 * allowing you to edit files directly in the browser and have those changes reflected in your local file system.
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   experimental: {
		 *     chromeDevtoolsWorkspace: true,
		 *   },
		 * });
		 * ```
		 *
		 * See the [experimental Chrome DevTools workspace feature documentation](https://docs.astro.build/en/reference/experimental-flags/chrome-devtools-workspace/) for more information.
		 */
		chromeDevtoolsWorkspace?: boolean;

		/**
		 * @name experimental.svgOptimizer
		 * @type {SvgOptimizer}
		 * @default `undefined`
		 * @version 6.2.0
		 * @description
		 * Enable SVG optimization at build time.
		 *
		 * When enabled, all imported SVG files will be optimized for smaller file sizes
		 * and better performance while maintaining visual quality.
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   experimental: {
		 *     // Enable with defaults
		 *     svgOptimizer: svgoOptimizer()
		 *   }
		 * });
		 * ```
		 *
		 * See the [experimental SVG optimization docs](https://docs.astro.build/en/reference/experimental-flags/svg-optimization/) for more information.
		 */
		svgOptimizer?: SvgOptimizer;

		/**
		 * @name experimental.collectionStorage
		 * @type {'single-file' | 'chunked' | { type: 'chunked', chunkSize: number }}
		 * @default `'single-file'`
		 * @version 7.1.0
		 * @description
		 *
		 * Controls how Astro persists the content layer data store.
		 *
		 * By default, the entire store is written to a single `data-store.json`
		 * file. For very large content collections, this file can grow large
		 * enough to hit platform file-size limits.
		 *
		 * When set to `'chunked'`, the store is split into files
		 * with a maximum size of 20 MiB each. To customize the maximum size,
		 * pass an object with `type: 'chunked'` and `chunkSize`. A 1 MiB limit
		 * is recommended for broad adapter compatibility.
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   experimental: {
		 *     collectionStorage: {
		 *       type: 'chunked',
		 *       chunkSize: 1024 * 1024,
		 *     },
		 *   },
		 * });
		 * ```
		 *
		 * See the [experimental data store chunking documentation](https://docs.astro.build/en/reference/experimental-flags/collection-storage/) for more information.
		 */
		collectionStorage?:
			| 'single-file'
			| 'chunked'
			| {
					type: 'chunked';
					/** Maximum UTF-8 byte size of each data store chunk. */
					chunkSize: number;
			  };

		/**
		 * @name experimental.collectionMetadata
		 * @type {boolean}
		 * @default `false`
		 * @version 7.5
		 * @description
		 *
		 * Enables `getCollectionsMetadata()` from `astro:content`, which lists every content collection of your project, build-time and live, with facts about each one: its name, its type, the name of its loader, and its descriptors.
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   experimental: {
		 *     collectionMetadata: true,
		 *   },
		 * });
		 * ```
		 *
		 * Descriptors are serializable values that a loader, or the `descriptors` option of `defineCollection()`, attaches to a collection, so that code can recognize a collection without knowing its name:
		 *
		 * ```ts
		 * import { getCollection, getCollectionsMetadata } from 'astro:content';
		 *
		 * const docs = (await getCollectionsMetadata()).filter(
		 *   (collection) => collection.descriptors.starlight === 'docs',
		 * );
		 * for (const { name } of docs) {
		 *   const entries = await getCollection(name);
		 * }
		 * ```
		 */
		collectionMetadata?: boolean;

		/**
		 * @name experimental.collectionStorageDrivers
		 * @type {boolean}
		 * @default `false`
		 * @version 7.5
		 * @description
		 *
		 * Enables the `storage` option of build-time content collections.
		 *
		 * By default, Astro stores collection entries in a data store bundled with your site and
		 * loaded into memory. A collection that defines `storage` keeps its entries in a storage
		 * driver (e.g. a SQLite database) instead. Pages then read only the entries they use, one at a time.
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   experimental: {
		 *     collectionStorageDrivers: true,
		 *   },
		 * });
		 * ```
		 *
		 * Then, set `storage` on the collections to keep in a driver:
		 *
		 * ```ts
		 * // src/content.config.ts
		 * import { defineCollection } from 'astro:content';
		 * import { glob } from 'astro/loaders';
		 * import { sqlite } from '@astrojs/collection-storage-sqlite';
		 *
		 * const docs = defineCollection({
		 *   loader: glob({ pattern: '**\/*.md', base: './src/docs' }),
		 *   storage: sqlite({ url: 'file:collections.db' }),
		 * });
		 *
		 * export const collections = { docs };
		 * ```
		 */
		collectionStorageDrivers?: boolean;

		/**
		 * @name experimental.incrementalBuild
		 * @type {boolean}
		 * @default `false`
		 * @version 7.2
		 * @description
		 *
		 * Enables incremental static builds. When enabled, pages with a `cacheKey` returned
		 * from `getStaticPaths()` can be skipped during subsequent builds if neither
		 * their data nor their dependencies have changed.
		 *
		 * On the first build, all pages are rendered normally and a cache manifest is saved.
		 * On subsequent builds, each page is checked against the manifest: if the page's
		 * `cacheKey` and the hash of its module dependency graph both match, the page is
		 * skipped and the previous output is preserved.
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   experimental: {
		 *     incrementalBuild: true,
		 *   },
		 * });
		 * ```
		 *
		 * In your dynamic routes, return a `cacheKey` from `getStaticPaths()`:
		 *
		 * ```js
		 * // src/pages/blog/[slug].astro
		 * export async function getStaticPaths() {
		 *   const posts = await fetchPosts();
		 *   return posts.map(post => ({
		 *     params: { slug: post.slug },
		 *     props: { post },
		 *     cacheKey: post.digest,
		 *   }));
		 * }
		 * ```
		 *
		 * In static pages and static endpoints, export a `getCacheKey()` function:
		 *
		 * ```ts
		 * // src/pages/rss.xml.ts
		 * export async function getCacheKey() {
		 *   const posts = await getCollection('blog');
		 *   return posts.map((post) => `${post.id}:${post.digest}`).sort().join(',');
		 * }
		 * ```
		 *
		 * A Vite plugin that serves data for many pages from one module can mark that module, so
		 * that a change to it does not re-render every page. Include the data each page uses in its
		 * `cacheKey` instead:
		 *
		 * ```ts
		 * import type { IncrementalBuildModuleMeta } from 'astro';
		 *
		 * // In the plugin's `load()` or `transform()` hook
		 * return {
		 *   code,
		 *   meta: { astroIncremental: { kind: 'content-data' } } satisfies IncrementalBuildModuleMeta,
		 * };
		 * ```
		 *
		 * See the [experimental incremental static builds](https://docs.astro.build/en/reference/experimental-flags/incremental-build/) for more information.
		 */
		incrementalBuild?: boolean;

		/**
		 * @name experimental.redirectPage
		 * @type {boolean}
		 * @default `false`
		 * @version 7.4
		 * @description
		 *
		 * Enables a custom redirect page: a `src/pages/3xx.astro` that Astro renders in place of its
		 * built-in redirect page for every redirect a static build generates.
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   experimental: {
		 *     redirectPage: true,
		 *   },
		 * });
		 * ```
		 *
		 * Astro renders the page once per redirect, passing that redirect's details as props:
		 *
		 * ```astro
		 * ---
		 * // src/pages/3xx.astro
		 * const { from, to, status, delay } = Astro.props;
		 * ---
		 * <meta http-equiv="refresh" content={`${delay};url=${to}`} />
		 * <p>This page has moved. <a href={to}>Continue to {to}</a>.</p>
		 * ```
		 *
		 * - `from`: the pathname being redirected away from.
		 * - `to`: the redirect destination.
		 * - `status`: the redirect's HTTP status code, such as `301` or `302`.
		 * - `delay`: how many seconds to wait before refreshing; `2` for a `302` and `0` otherwise.
		 *
		 * Your page must include a `<meta http-equiv="refresh">` tag pointing at `to`, because in a
		 * static build that tag is the redirect. Astro warns during the build when it is missing.
		 *
		 * See the [experimental redirect page documentation](https://docs.astro.build/en/reference/experimental-flags/redirect-page/) for more information.
		 */
		redirectPage?: boolean;

		/**
		 * @name experimental.parallelPrerender
		 * @type {boolean | { workers?: number }}
		 * @default `false`
		 * @version 7.4
		 * @description
		 *
		 * Renders static pages on multiple CPU cores during `astro build`. This can make builds of large
		 * sites faster, but uses more memory.
		 *
		 * By default, Astro uses all available CPU cores but one. Set `workers` to use fewer, for example
		 * if your build runs out of memory.
		 *
		 * ```js
		 * // astro.config.mjs
		 * import { defineConfig } from 'astro/config';
		 *
		 * export default defineConfig({
		 *   experimental: { parallelPrerender: { workers: 4 } },
		 * });
		 * ```
		 *
		 * See the [experimental parallel prerendering docs](https://docs.astro.build/en/reference/experimental-flags/parallel-prerender/) for more information.
		 */
		parallelPrerender?: boolean | { workers?: number };
	};
}

/**
 * Resolved Astro Config
 *
 * Config with user settings along with all defaults filled in.
 */
export interface AstroConfig extends AstroConfigType {
	// Public:
	// This is a more detailed type than zod validation gives us.
	// TypeScript still confirms zod validation matches this type.
	integrations: AstroIntegration[];
}
/**
 * An inline Astro config that takes highest priority when merging with the user config,
 * and includes inline-specific options to configure how Astro runs.
 */
export interface AstroInlineConfig extends AstroUserConfig, AstroInlineOnlyConfig {}
export interface AstroInlineOnlyConfig {
	/**
	 * A custom path to the Astro config file. If relative, it'll resolve based on the current working directory.
	 * Set to false to disable loading any config files.
	 *
	 * If this value is undefined or unset, Astro will search for an `astro.config.(js,mjs,ts)` file relative to
	 * the `root` and load the config file if found.
	 *
	 * The inline config passed in this object will take the highest priority when merging with the loaded user config.
	 */
	configFile?: string | false;
	/**
	 * The mode used when developing or building your site. It's passed to Vite that affects the value of `import.meta.env.MODE`
	 * and how `.env` files are loaded, which also affects the values of `astro:env`. See the
	 * [environment variables documentation](https://docs.astro.build/en/guides/environment-variables/) for more details.
	 *
	 * To output a development-based build, you can run `astro build` with the `--devOutput` flag.
	 *
	 * @default "development" for `astro dev`, "production" for `astro build`
	 */
	mode?: string;
	/**
	 * The logging level to filter messages logged by Astro.
	 * - "debug": Log everything, including noisy debugging diagnostics.
	 * - "info": Log informational messages, warnings, and errors.
	 * - "warn": Log warnings and errors.
	 * - "error": Log errors only.
	 * - "silent": No logging.
	 *
	 * @default "info"
	 */
	logLevel?: AstroLoggerLevel;
	/**
	 * Clear the content layer cache, forcing a rebuild of all content entries.
	 */
	force?: boolean;
	/**
	 * @internal for testing only, use `logLevel` instead.
	 */
	_logger?: AstroLogger;
}
