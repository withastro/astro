import colors from 'piccolore';
import {
	collapseDuplicateSlashes,
	prependForwardSlash,
	stripRequestBase,
} from '@astrojs/internal-helpers/path';
import { deserializeActionResult } from '../../actions/runtime/client.js';
import { createCallAction, createGetActionResult, hasActionPayload } from '../../actions/utils.js';
import type { ActionAPIContext } from '../../actions/runtime/types.js';
import type { ComponentInstance } from '../../types/astro.js';
import type { Params, Props, RewritePayload } from '../../types/public/common.js';
import type { APIContext, AstroGlobal } from '../../types/public/context.js';
import type { RouteData, SSRResult } from '../../types/public/internal.js';
import { AstroCookies } from '../cookies/index.js';
import { Slots } from '../render/index.js';
import {
	abortRequestSymbol,
	ASTRO_GENERATOR,
	fetchStateSymbol,
	originPathnameSymbol,
	responseSentSymbol,
} from '../constants.js';
import type { CspKind } from '../csp/config.js';
import { normalizeCspResourceEntry, pushDirective } from '../csp/runtime.js';
import { generateCspDigest } from '@astrojs/runtime/_internal/core/encryption.js';
import { AstroError, AstroErrorData } from '@astrojs/runtime/_internal/core/errors/index.js';
import {
	computeCurrentLocale as computeCurrentLocaleUtil,
	computeCurrentLocaleFromParams,
	computePreferredLocale as computePreferredLocaleUtil,
	computePreferredLocaleList as computePreferredLocaleListUtil,
} from '../../i18n/utils.js';

import { getParams, getProps } from '../render/index.js';
import { executeRewrite } from '../rewrites/handler.js';
import { isRoute404or500, isRouteServerIsland } from '../routing/match.js';
import { validateAndDecodePathname } from '../util/pathname.js';
import { setPathname } from '../util/normalized-url.js';
import { getOriginPathname, setOriginPathname } from '../routing/rewrite.js';
import { computePathnameFromDomain } from '../i18n/domain.js';
import {
	getCustom404Route,
	getDefaultStatusCode,
	routeHasHtmlExtension,
} from '../routing/helpers.js';
import type { RenderErrorOptions, ResolvedRenderOptions } from '../app/base.js';
import { getRenderOptions } from '../app/render-options.js';
import { getFirstForwardedValue, validateForwardedHeaders } from '../app/validate-headers.js';
import type { SSRManifest } from '../app/types.js';
import { getEnvironment, type RequestLogPayload } from '../environment/index.js';
import { getLogger } from '../logger/manifest-logger.js';
import { astroToRuntimeLogger, type AstroLogger } from '../logger/core.js';
import { getSite } from '../manifest/derived.js';
import { getRouteCache } from '../render/route-cache.js';
import { getRouteTable, matchAllRoutes, matchRoute } from '../routing/route-table.js';
import { getServerIslands } from '../server-islands/mappings.js';

const slotValuesSymbol = Symbol('astro.slotValues');

/** Captures the body of each `<script>` element in an HTML string. */
const INLINE_SCRIPT_RE = /<script\b[^>]*>([\s\S]*?)<\/script>/g;

type AstroSlotValues = {
	[slotValuesSymbol]: Record<string, any> | null;
};

type AstroComponentPartial = Omit<AstroGlobal, 'self' | 'slots'> & Partial<AstroSlotValues>;

/**
 * Per-render facade inputs passed by `BaseApp.render`'s fast path to the
 * internal `FetchState` constructor and stored as plain state fields.
 *
 * MEMBERSHIP CLAMP: frozen at `{ streaming?, renderError?, logRequest? }`.
 * Any addition must be facade-INSTANCE behavior — something a public
 * overridable/reassignable method dispatches — never static or per-manifest
 * data. This type is never exported from a public entrypoint;
 * only `BaseApp.render` constructs it; only the `FetchState` constructor
 * consumes it; it is never stored on a request, in a registry, or passed to
 * any other function.
 */
export interface FacadeHooks {
	/** Overrides the environment's `defaultStreaming` for this render. */
	streaming?: boolean;
	/**
	 * Late-bound `app.renderError` dispatch for deep chain-internal error
	 * reroutes (preserves cloudflare's instance-property reassignment).
	 */
	renderError?: (request: Request, options: RenderErrorOptions) => Promise<Response>;
	/** Late-bound `app.logThisRequest` dispatch (dev request lines). */
	logRequest?: (payload: RequestLogPayload) => void;
}

/**
 * Describes a lazily-created value that handlers can contribute to the
 * request context. `create` is called at most once (on first `resolve`);
 * `finalize` runs during `finalizeAll` to clean up / persist.
 *
 * @internal Not for use by 3rd-party code. May change without notice.
 */
export interface ContextProvider<T> {
	/** Factory called lazily on the first `resolve(key)`. */
	create: () => T;
	/** Optional cleanup / persist callback. Receives the created value. */
	finalize?: (value: T) => Promise<void> | void;
}

/**
 * The public contract of {@link FetchState} exposed to user-land code
 * (custom fetch handlers, Hono middleware, etc.).
 *
 * Only the members listed here are part of the stable public API.
 * Everything else on the concrete `FetchState` class is internal and
 * may change without notice.
 *
 * If you add a new member to `FetchState` that should be user-visible,
 * add it here first — the `implements` clause on the class ensures a
 * compile-time error if the class falls out of sync.
 */
export interface AstroFetchState {
	/** The incoming request. */
	readonly request: Request;
	/** Normalized URL derived from the request. */
	readonly url: URL;
	/** Base-stripped, decoded pathname of the request. */
	readonly pathname: string;
	/** The matched route for this request, if any. */
	readonly routeData: RouteData | undefined;
	/** Cookies for this request. */
	readonly cookies: AstroCookies;
	/** Request-scoped locals object, shared with user middleware. */
	readonly locals: App.Locals;
	/** Route params derived from routeData + pathname. */
	readonly params: Params | undefined;
	/** The `Response` produced by handlers, if any. Set after rendering. */
	response: Response | undefined;
	/** Default HTTP status for the rendered response. */
	status: number;

	/**
	 * Triggers a rewrite to a different route.
	 *
	 * [Astro reference](https://docs.astro.build/en/guides/routing/#rewrites)
	 */
	rewrite(payload: RewritePayload): Promise<Response>;
}

/**
 * Retrieves the `FetchState` stashed on an `APIContext` by
 * `FetchState.getAPIContext()`. Throws if not found — this indicates
 * the context was not created through Astro's request pipeline.
 */
export function getFetchStateFromAPIContext(context: APIContext): FetchState {
	const state = (context as any)[fetchStateSymbol] as FetchState | undefined;
	if (!state) {
		throw new Error(
			"FetchState not found on APIContext. This is an internal error — the context was not created through Astro's request pipeline.",
		);
	}
	return state;
}

/**
 * External `<link href>` / `<script src>` entries are stored with empty
 * `children`. Hashing that empty string puts the SHA of `''` in CSP and
 * disables `'unsafe-inline'` for that directive.
 */
function isInlineCspHeadContent(element: {
	children: string;
	props?: Record<string, unknown>;
}): boolean {
	if (!element.children) return false;
	const props = element.props ?? {};
	return props.href == null && props.src == null;
}

/**
 * Holds per-request state as it flows through the handler pipeline.
 *
 * **This class is user-facing** via `astro/fetch` and `astro/hono`.
 * The {@link AstroFetchState} interface defines the stable public
 * surface. Members not on that interface are internal and
 * may change without notice.
 *
 * Performance note: fields on this class are plain properties — ES
 * private fields (`#foo`) have a non-zero per-access cost in V8
 * which is measurable on the hot render path, so `#` is used only
 * for rarely-accessed memoized caches and Maps.
 */
export class FetchState implements AstroFetchState {
	/** The manifest — the single ambient source of static, build-time data. */
	manifest: SSRManifest;
	/** The manifest's identity-stable logger, captured once at construction. */
	logger: AstroLogger;
	/**
	 * Whether page renders stream. From the facade hooks on the fast path,
	 * else the environment's default.
	 */
	streaming: boolean;
	/**
	 * Internal facade hook: late-bound `app.renderError` dispatch. Undefined on
	 * bare and custom-handler paths — those fall through to the environment's
	 * error strategy (`renderErrorPage`).
	 */
	renderError: ((request: Request, options: RenderErrorOptions) => Promise<Response>) | undefined;
	/**
	 * Internal facade hook: late-bound `app.logThisRequest` dispatch. Undefined
	 * on bare and custom-handler paths — those fall through to the
	 * environment's `logRequest` behavior.
	 */
	logRequest: ((payload: RequestLogPayload) => void) | undefined;
	/**
	 * The request to render. Mutated during rewrites so subsequent renders
	 * see the rewritten URL.
	 */
	request: Request;
	routeData: RouteData | undefined;
	/**
	 * The pathname to use for routing and rendering. Starts out as the raw,
	 * base-stripped, decoded pathname from the request. May be further
	 * normalized by `handleRequest` after routeData is known (in dev, when
	 * the matched route has no `.html` extension, `.html` / `/index.html`
	 * suffixes are stripped).
	 */
	pathname: string;
	/** Resolved render options (addCookieHeader, clientAddress, locals, etc.). */
	readonly renderOptions: ResolvedRenderOptions;
	/** When the request started, used to log duration. */
	readonly timeStart: number;

	/**
	 * The route's loaded component module. Set before middleware runs; may
	 * be swapped during in-flight rewrites from inside the middleware chain.
	 */
	componentInstance: ComponentInstance | undefined;
	/**
	 * Slot overrides supplied by the container API. `undefined` for HTTP
	 * requests — `PagesHandler` coalesces to `{}` on read so we don't
	 * allocate an empty object per request.
	 */
	slots: Record<string, any> | undefined;
	/**
	 * The `Response` produced by handlers, if any. Set after page
	 * rendering or middleware completes.
	 */
	response: Response | undefined;
	/** Explicitly assigned status; `undefined` until a caller sets one. */
	#status: number | undefined;
	/**
	 * Default HTTP status for the rendered response. Callers override
	 * before rendering runs (e.g. `handleRequest` sets this from
	 * `BaseApp.getDefaultStatusCode`; error handlers set `404` / `500`).
	 * Reads `200` until assigned.
	 */
	get status(): number {
		return this.#status ?? 200;
	}
	set status(value: number) {
		this.#status = value;
	}
	/**
	 * Sets `status` from the matched route (see `getDefaultStatusCode`)
	 * unless a caller already assigned one.
	 */
	applyDefaultStatus(): void {
		if (this.#status === undefined && this.routeData) {
			this.#status = getDefaultStatusCode(this.manifest, this.routeData, this.pathname);
		}
	}
	/** Whether user middleware should be skipped for this request. */
	skipMiddleware = false;
	/**
	 * Set to `true` when the request path was encoded too many times to fully
	 * decode, or is not valid percent-encoded UTF-8 (see
	 * {@link validateAndDecodePathname}). These requests are rejected with a
	 * `400` before middleware or routing run.
	 */
	invalidEncoding = false;
	/** A flag that tells the render content if the rewriting was triggered. */
	isRewriting = false;
	/** A safety net in case of loops (rewrite counter). */
	counter = 0;
	/** Cookies for this request. Created lazily on first access. */
	cookies: AstroCookies;
	/** Route params derived from routeData + pathname. Computed lazily. */
	#params: Params | undefined;
	get params(): Params | undefined {
		if (!this.#params && this.routeData) {
			this.#params = getParams(this.routeData, this.pathname);
		}
		return this.#params;
	}
	set params(value: Params | undefined) {
		this.#params = value;
	}
	/** Normalized URL for this request. */
	url: URL;
	/** Client address for this request. */
	clientAddress: string | undefined;
	/**
	 * Aborts the incoming request's `signal`, when the adapter that created the request provides a
	 * way to (see {@link abortRequestSymbol}). Read once from the original request, because the
	 * request objects rebuilt for rewrites and forwarded URLs share its signal but not its symbols.
	 * For a HEAD request without one, `this.request` is rebuilt with a signal this function aborts.
	 */
	readonly abortRequest: (() => void) | undefined;
	/** Whether this is a partial render (container API). */
	partial: boolean | undefined;
	/** Internal metadata about the current response route type. */
	responseRouteType: 'page' | 'fallback' | undefined;
	/** Internal flag to prevent rerouting this response to an error page. */
	skipErrorReroute = false;
	/** Whether to inject CSP meta tags. */
	shouldInjectCspMetaTags: boolean | undefined;
	/** Request-scoped locals object, shared with user middleware. */
	locals: App.Locals = {} as App.Locals;

	/**
	 * Memoized `props` (see `getProps`). `null` means "not yet computed"
	 * — using `null` (rather than `undefined`) keeps the hidden class
	 * stable and distinct from a valid-but-empty result.
	 */
	props: APIContext['props'] | null = null;
	/** Memoized `ActionAPIContext` (see `getActionAPIContext`). */
	actionApiContext: ActionAPIContext | null = null;
	/** Memoized `APIContext` (see `getAPIContext`). */
	apiContext: APIContext | null = null;

	/** Registered context providers keyed by name. Lazy-initialized on first provide(). */
	#providers: Map<string, ContextProvider<unknown>> | undefined;
	/** Cached values from resolved providers. Lazy-initialized on first resolve(). */
	#providersResolvedValues: Map<string, unknown> | undefined;
	/** Cached promise for lazy component instance loading. */
	#componentInstancePromise: Promise<ComponentInstance> | undefined;
	/** SSR result for the current page render. */
	result: SSRResult | undefined;
	/**
	 * CSP operations called before the SSR result exists (e.g. from middleware before
	 * `next()`). They are replayed on every result created by `createResult`.
	 */
	#pendingCspOperations: Array<(result: SSRResult) => void> = [];
	/** Initial props (from container/error handler). */
	initialProps: Props = {};
	/** Memoized Astro page partial. */
	#astroPagePartial?: Omit<AstroGlobal, 'props' | 'self' | 'slots'>;
	/**
	 * Locale-prefixed pathname derived from the Host header for domain-based
	 * i18n routing (e.g. `/en/boats/1/foo`), or `undefined` when the request
	 * isn't served from a locale-mapped domain. When set, `this.pathname` is
	 * derived from it so locale/param resolution match the route pattern.
	 */
	#domainPathname: string | undefined;
	/** Memoized current locale. */
	#currentLocale: APIContext['currentLocale'];
	/** Memoized preferred locale. */
	#preferredLocale: APIContext['preferredLocale'];
	/** Memoized preferred locale list. */
	#preferredLocaleList: APIContext['preferredLocaleList'];

	constructor(
		manifest: SSRManifest,
		request: Request,
		options?: ResolvedRenderOptions,
		hooks?: FacadeHooks,
	) {
		this.manifest = manifest;
		this.logger = getLogger(manifest);
		this.streaming = hooks?.streaming ?? getEnvironment(manifest).defaultStreaming(manifest);
		this.renderError = hooks?.renderError;
		this.logRequest = hooks?.logRequest;
		this.request = request;
		// Accept options directly (fast path from BaseApp.render) or fall
		// back to reading them from the request symbol (user fetch handlers).
		options ??= getRenderOptions(request);
		this.routeData = options?.routeData;
		const self = this;
		this.renderOptions = {
			...(options ?? {
				addCookieHeader: false,
				clientAddress: undefined,
				prerenderedErrorPageFetch: fetch,
				routeData: undefined,
				waitUntil: undefined,
			}),
			get locals() {
				return self.locals;
			},
		};

		this.componentInstance = undefined;
		this.slots = undefined;
		// Parse the URL once and derive both pathname and url from it.
		const url = new URL(request.url);
		const publicPathname = this.#normalizePathname(url.pathname);
		const pathname = this.#computePathname(publicPathname);
		setPathname(url, publicPathname);
		setPathname(url, collapseDuplicateSlashes(url.pathname));
		// For domain-based i18n routing, the locale prefix is derived from the
		// request's Host header rather than its URL. When a locale is detected,
		// the resulting pathname includes the prefix (e.g. /en/boats/1/foo) that
		// the matched route pattern expects — use it instead of the raw URL
		// pathname so param and locale resolution produce correct values.
		const domainPathname = computePathnameFromDomain(
			request,
			url,
			manifest.i18n,
			manifest.base,
			manifest.trailingSlash,
			manifest.allowedDomains,
			this.logger,
			pathname,
		);
		if (domainPathname) {
			this.#domainPathname = domainPathname;
			this.pathname = domainPathname;
		} else {
			this.pathname = pathname;
		}
		this.timeStart = performance.now();
		this.clientAddress = options?.clientAddress;
		const abortRequest = Reflect.get(request, abortRequestSymbol);
		if (typeof abortRequest === 'function') {
			this.abortRequest = abortRequest;
		} else if (request.method === 'HEAD') {
			// `renderEndpoint()` cancels the body it discards for HEAD requests. Handlers that clean up
			// only on `request.signal` need that signal to abort first, or their next `enqueue()` throws.
			// The dev server and adapters that pass the platform's request don't provide a way to abort
			// it, so give the request a signal that Astro can abort.
			// Built from the URL rather than the request itself, which would carry over a body that some
			// hosts attach to HEAD requests (see `copyRequest()`).
			const controller = new AbortController();
			this.request = new Request(request.url, {
				method: 'HEAD',
				headers: request.headers,
				referrer: request.referrer,
				referrerPolicy: request.referrerPolicy,
				mode: request.mode,
				credentials: request.credentials,
				cache: request.cache,
				redirect: request.redirect,
				integrity: request.integrity,
				keepalive: request.keepalive,
				signal: AbortSignal.any([request.signal, controller.signal]),
			});
			// The `Request` constructor drops non-standard properties such as Cloudflare's
			// `request.cf`, which users read from `Astro.request.cf`.
			if ('cf' in request) {
				Object.defineProperty(this.request, 'cf', {
					value: Reflect.get(request, 'cf'),
					enumerable: true,
				});
			}
			this.abortRequest = () => controller.abort();
		} else {
			this.abortRequest = undefined;
		}
		this.locals = (options?.locals ?? {}) as App.Locals;
		this.url = url;
		this.cookies = new AstroCookies(request, this.logger);

		// Apply X-Forwarded-* headers only when the user has configured
		// allowedDomains — without it, forwarded headers are never trusted
		// and the validation is a no-op. This avoids header lookups on the
		// hot path for the vast majority of apps.
		if (
			manifest.allowedDomains &&
			manifest.allowedDomains.length > 0 &&
			!this.routeData?.prerender
		) {
			this.#applyForwardedHeaders();
		}

		// Set origin pathname for rewrite tracking. Use this.request
		// (not the local parameter) because #applyForwardedHeaders()
		// may have reconstructed it with a forwarded URL.
		if (!Reflect.get(this.request, originPathnameSymbol)) {
			setOriginPathname(this.request, this.pathname, manifest.trailingSlash, manifest.buildFormat);
		}

		// Eagerly resolve the route when it wasn't provided via render
		// options. In dev the route is always passed through render options
		// (handleRequest calls devMatch before render). In production
		// app.match() is synchronous.
		this.#resolveRouteData();
	}

	/**
	 * Triggers a rewrite. Delegates to the rewrites handler module.
	 */
	rewrite(payload: RewritePayload): Promise<Response> {
		return executeRewrite(this, payload);
	}

	/**
	 * Creates the SSR result for the current page render.
	 */
	async createResult(mod: ComponentInstance, ctx: ActionAPIContext): Promise<SSRResult> {
		const manifest = this.manifest;
		// `getEnvironment` is read at point of use (not captured at construction)
		// so mid-life re-registrations (build's two-phase init) are observed.
		const env = getEnvironment(manifest);
		const { clientDirectives, inlinedScripts, compressHTML } = manifest;
		const renderers = env.getRenderers(manifest);
		// One arrow per `createResult` call (once per page render / rewrite),
		// not per render node.
		const resolve = (specifier: string) => env.resolve(manifest, specifier);
		const routeData = this.routeData!;
		const { links, scripts, styles } = await env.headElements(manifest, routeData);

		const extraStyleHashes: string[] = [];
		const extraScriptHashes: string[] = [];
		const shouldInjectCspMetaTags =
			this.shouldInjectCspMetaTags ?? manifest.shouldInjectCspMetaTags;
		const cspAlgorithm = manifest.csp?.algorithm ?? 'SHA-256';
		if (shouldInjectCspMetaTags) {
			for (const style of styles) {
				if (!isInlineCspHeadContent(style)) continue;
				extraStyleHashes.push(await generateCspDigest(style.children, cspAlgorithm));
			}
			for (const script of scripts) {
				if (!isInlineCspHeadContent(script)) continue;
				extraScriptHashes.push(await generateCspDigest(script.children, cspAlgorithm));
			}
			// Renderer hydration scripts (e.g. Solid's `_$HY` bootstrap) are inlined into the body, but
			// with streaming the CSP header is sent before the body renders, so hash them up front.
			for (const renderer of renderers) {
				const hydrationScript = renderer.ssr.renderHydrationScript?.();
				if (!hydrationScript) continue;
				for (const [, content] of hydrationScript.matchAll(INLINE_SCRIPT_RE)) {
					if (content) extraScriptHashes.push(await generateCspDigest(content, cspAlgorithm));
				}
			}
		}

		const componentMetadata =
			(await env.componentMetadata(manifest, routeData)) ?? manifest.componentMetadata;
		const headers = new Headers({ 'Content-Type': 'text/html' });
		const partial = typeof this.partial === 'boolean' ? this.partial : Boolean(mod.partial);
		const actionResult = hasActionPayload(this.locals)
			? deserializeActionResult(this.locals._actionPayload.actionResult)
			: undefined;
		const status = this.status;
		const response = {
			status: actionResult?.error ? actionResult?.error.status : status,
			statusText: actionResult?.error ? actionResult?.error.type : 'OK',
			get headers() {
				return headers;
			},
			set headers(_) {
				throw new AstroError(AstroErrorData.AstroResponseHeadersReassigned);
			},
		} satisfies AstroGlobal['response'];

		const state = this;
		const result: SSRResult = {
			base: manifest.base,
			serverIslandRoutePrefix: manifest.serverIslandRoutePrefix,
			userAssetsBase: manifest.userAssetsBase,
			cancelled: false,
			clientDirectives,
			inlinedScripts,
			componentMetadata,
			compressHTML,
			cookies: this.cookies,
			createAstro: (props, slots) => state.createAstro(result, props, slots, ctx),
			links,
			// SAFETY: createResult is only called after route resolution, so routeData
			// is always set and the params getter always returns a value.
			params: this.params!,
			partial,
			pathname: this.pathname,
			logger: env.logsStreamErrors ? astroToRuntimeLogger(this.logger) : undefined,
			renderers,
			resolve,
			response,
			request: this.request,
			scripts,
			styles,
			actionResult,
			async getServerIslandNameMap() {
				const serverIslands = await getServerIslands(manifest);
				return serverIslands.serverIslandNameMap ?? new Map();
			},
			key: manifest.key,
			trailingSlash: manifest.trailingSlash,
			_metadata: {
				hasHydrationScript: false,
				rendererSpecificHydrationScripts: new Set(),
				hasRenderedHead: false,
				renderedScripts: new Set(),
				hasDirectives: new Set(),
				hasRenderedServerIslandRuntime: false,
				headInTree: false,
				extraHead: [],
				extraStyleHashes,
				extraScriptHashes,
				propagators: new Set(),
				routeHasPropagation: false,
				pendingSlotEvaluations: [],
				templateDepth: 0,
			},
			cspDestination: manifest.csp?.cspDestination ?? (routeData.prerender ? 'meta' : 'header'),
			shouldInjectCspMetaTags,
			cspAlgorithm,
			directives: manifest.csp?.directives ? [...manifest.csp.directives] : [],
			// Deprecated flat fields, kept for back-compat. Seeded from the manifest; the runtime CSP
			// API updates the structured `scriptDirective`/`styleDirective` below (which the renderer
			// reads), not these.
			scriptHashes: manifest.csp?.scriptHashes ? [...manifest.csp.scriptHashes] : [],
			scriptResources: manifest.csp?.scriptResources ? [...manifest.csp.scriptResources] : [],
			styleHashes: manifest.csp?.styleHashes ? [...manifest.csp.styleHashes] : [],
			styleResources: manifest.csp?.styleResources ? [...manifest.csp.styleResources] : [],
			isStrictDynamic: manifest.csp?.isStrictDynamic ?? false,
			// Structured fields (source of truth). Arrays are cloned so per-request runtime inserts
			// don't mutate the shared manifest.
			scriptDirective: {
				resources: manifest.csp?.scriptDirective ? [...manifest.csp.scriptDirective.resources] : [],
				hashes: manifest.csp?.scriptDirective ? [...manifest.csp.scriptDirective.hashes] : [],
				strictDynamic: manifest.csp?.scriptDirective?.strictDynamic ?? false,
			},
			styleDirective: {
				resources: manifest.csp?.styleDirective ? [...manifest.csp.styleDirective.resources] : [],
				hashes: manifest.csp?.styleDirective ? [...manifest.csp.styleDirective.hashes] : [],
			},
			speculationRulesContent: manifest.csp?.speculationRulesContent,
			importMapContent: manifest.csp?.importMapContent,
			internalFetchHeaders: manifest.internalFetchHeaders,
		};

		for (const operation of this.#pendingCspOperations) {
			operation(result);
		}
		this.result = result;
		return result;
	}

	/**
	 * Creates the Astro global object for a component render.
	 */
	createAstro(
		result: SSRResult,
		props: Record<string, any>,
		slotValues: Record<string, any> | null,
		apiContext: ActionAPIContext,
	): AstroGlobal {
		// The page partial (prototype for the Astro global) is cached for the
		// lifetime of the request since it only depends on route-level state
		// (cookies, locals, params, etc.). On the first call it's created and
		// cached; subsequent components reuse it. During a rewrite the route
		// changes, so we must recreate it to pick up the new state.
		let astroPagePartial;
		if (this.isRewriting) {
			this.#astroPagePartial = this.createAstroPagePartial(result, apiContext);
		}
		this.#astroPagePartial ??= this.createAstroPagePartial(result, apiContext);
		astroPagePartial = this.#astroPagePartial;
		// Plain stores, always in the same order, give every Astro global one shared hidden class;
		// `Object.defineProperty` would force a per-object shape change on this hot path.
		const Astro: AstroComponentPartial = Object.create(astroPagePartial);
		Astro.props = props;
		(Astro as any).self = null;
		Astro[slotValuesSymbol] = slotValues;

		return Astro as AstroGlobal;
	}

	/**
	 * Creates the Astro page-level partial (prototype for Astro global).
	 */
	createAstroPagePartial(
		result: SSRResult,
		apiContext: ActionAPIContext,
	): Omit<AstroGlobal, 'props' | 'self' | 'slots'> {
		const state = this;
		const { cookies, locals, params, logger, url } = this;
		const { response } = result;
		const redirect = (path: string, status = 302) => {
			if ((state.request as any)[responseSentSymbol]) {
				throw new AstroError({
					...AstroErrorData.ResponseSentError,
				});
			}
			return new Response(null, { status, headers: { Location: path } });
		};

		const rewrite = async (reroutePayload: RewritePayload) => {
			return await state.rewrite(reroutePayload);
		};

		const callAction = createCallAction(apiContext);

		const partial: Record<string, any> = {
			generator: ASTRO_GENERATOR,
			routePattern: this.routeData!.route,
			isPrerendered: this.routeData!.prerender,
			cookies,
			get slots(): Slots {
				const slotsByAstro = (result._metadata.slotsByAstro ??= new WeakMap());
				let slots = slotsByAstro.get(this);
				if (slots === undefined) {
					slots = new Slots(
						result,
						(this as Partial<AstroSlotValues>)[slotValuesSymbol] ?? null,
						logger,
					);
					slotsByAstro.set(this, slots);
				}
				return slots;
			},
			get clientAddress() {
				return state.getClientAddress();
			},
			get currentLocale() {
				return state.computeCurrentLocale();
			},
			params,
			get preferredLocale() {
				return state.computePreferredLocale();
			},
			get preferredLocaleList() {
				return state.computePreferredLocaleList();
			},
			locals,
			redirect,
			rewrite,
			request: this.request,
			response,
			site: getSite(this.manifest),
			getActionResult: createGetActionResult(locals),
			get callAction() {
				return callAction;
			},
			url,
			get originPathname() {
				return getOriginPathname(state.request);
			},
			get csp() {
				return state.getCsp();
			},
			get logger(): APIContext['logger'] {
				return astroToRuntimeLogger(logger);
			},
		};

		this.defineProviderGetters(partial);

		return partial as Omit<AstroGlobal, 'props' | 'self' | 'slots'>;
	}

	getClientAddress(): string {
		const { clientAddress } = this;
		const routeData = this.routeData!;

		if (routeData.prerender) {
			throw new AstroError({
				...AstroErrorData.PrerenderClientAddressNotAvailable,
				message: AstroErrorData.PrerenderClientAddressNotAvailable.message(routeData.component),
			});
		}

		if (clientAddress) {
			return clientAddress;
		}

		if (this.manifest.adapterName) {
			throw new AstroError({
				...AstroErrorData.ClientAddressNotAvailable,
				message: AstroErrorData.ClientAddressNotAvailable.message(this.manifest.adapterName),
			});
		}

		throw new AstroError(AstroErrorData.StaticClientAddressNotAvailable);
	}

	getCookies(): AstroCookies {
		return this.cookies;
	}

	getCsp(): APIContext['csp'] {
		const state = this;
		if (!this.manifest.csp) {
			if (getEnvironment(this.manifest).runtimeMode === 'production') {
				this.logger.warn(
					'csp',
					`context.csp was used when rendering the route ${colors.green(state.routeData!.route)}, but CSP was not configured. For more information, see https://docs.astro.build/en/reference/configuration-reference/#securitycsp`,
				);
			}
			return undefined;
		}
		// Dedupe fallback warnings to once per family+kind for the lifetime of this request.
		const warnedFallback = new Set<string>();
		const warnFallback = (result: SSRResult, family: 'script' | 'style', kind: CspKind) => {
			if (kind === 'default') {
				return;
			}
			const directive = family === 'script' ? result.scriptDirective : result.styleDirective;
			// Astro's element hashes are folded into the `-elem` directive automatically, so the
			// footgun is specifically user-provided `default`-kind resources on the general directive,
			// which do NOT carry over to the more specific directive.
			const defaultResources = directive.resources
				.map(normalizeCspResourceEntry)
				.filter((entry) => entry.kind === 'default')
				.map((entry) => entry.resource);
			if (defaultResources.length === 0) {
				return;
			}
			const key = `${family}:${kind}`;
			if (warnedFallback.has(key)) {
				return;
			}
			warnedFallback.add(key);
			const general = `${family}-src`;
			const specific = `${general}-${kind === 'element' ? 'elem' : 'attr'}`;
			state.logger.warn(
				'csp',
				`A resource was added to \`${specific}\`, but \`${general}\` also defines custom resources (${defaultResources.join(
					' ',
				)}). Because \`${specific}\` overrides \`${general}\` for its scope (browsers do not fall back), those resources will not apply there. Add them to \`${specific}\` as well if needed.`,
			);
		};
		// Middleware runs before the page creates its SSR result, so calls made then are
		// queued and applied once the result exists.
		const apply = (operation: (result: SSRResult) => void) => {
			if (state.result) {
				operation(state.result);
			} else {
				state.#pendingCspOperations.push(operation);
			}
		};
		return {
			insertDirective(payload) {
				apply((result) => {
					result.directives = pushDirective(result.directives, payload);
				});
			},
			insertScriptResource(payload) {
				apply((result) => {
					warnFallback(result, 'script', normalizeCspResourceEntry(payload).kind);
					result.scriptDirective.resources.push(payload);
				});
			},
			insertStyleResource(payload) {
				apply((result) => {
					warnFallback(result, 'style', normalizeCspResourceEntry(payload).kind);
					result.styleDirective.resources.push(payload);
				});
			},
			insertStyleHash(payload) {
				apply((result) => result.styleDirective.hashes.push(payload));
			},
			insertScriptHash(payload) {
				apply((result) => result.scriptDirective.hashes.push(payload));
			},
		};
	}

	computeCurrentLocale() {
		const {
			url,
			manifest: { i18n },
			routeData,
		} = this;
		if (!i18n || !routeData) return;

		const { defaultLocale, locales, strategy } = i18n;

		const fallbackTo =
			strategy === 'pathname-prefix-other-locales' || strategy === 'domains-prefix-other-locales'
				? defaultLocale
				: undefined;

		if (this.#currentLocale) {
			return this.#currentLocale;
		}

		let computedLocale;
		if (isRouteServerIsland(routeData)) {
			let referer = this.request.headers.get('referer');
			if (referer) {
				if (URL.canParse(referer)) {
					referer = new URL(referer).pathname;
				}
				computedLocale = computeCurrentLocaleUtil(referer, locales, defaultLocale);
			}
		} else {
			let pathname = routeData.pathname;
			// For domain-based i18n the locale prefix comes from the Host header,
			// not the URL. `this.pathname` carries the locale-prefixed path the
			// route matched against (e.g. `/en/boats/1/foo`), whereas `url.pathname`
			// does not. This matters for dynamic routes, which have no static
			// `routeData.pathname` to fall back to. See #16854.
			if (this.#domainPathname) {
				pathname = this.pathname;
			} else if (url && !routeData.pattern.test(url.pathname)) {
				for (const fallbackRoute of routeData.fallbackRoutes) {
					if (fallbackRoute.pattern.test(url.pathname)) {
						pathname = fallbackRoute.pathname;
						break;
					}
				}
			}
			pathname =
				pathname && !isRoute404or500(routeData) ? pathname : (url.pathname ?? this.pathname);
			computedLocale = computeCurrentLocaleUtil(pathname, locales, defaultLocale);
			// routeData.params is the route's parameter *names* (e.g. ['lang']);
			// this.params is the resolved *values* for this request (e.g. { lang: 'en' }).
			// If the route has parameters, the locale may be embedded in them.
			if (routeData.params.length > 0) {
				// SAFETY: routeData is set (guarded above), so the params getter resolves.
				const localeFromParams = computeCurrentLocaleFromParams(this.params!, locales);
				if (localeFromParams) {
					computedLocale = localeFromParams;
				}
			}
		}

		this.#currentLocale = computedLocale ?? fallbackTo;
		return this.#currentLocale;
	}

	computePreferredLocale() {
		const {
			manifest: { i18n },
			request,
		} = this;
		if (!i18n) return;
		return (this.#preferredLocale ??= computePreferredLocaleUtil(request, i18n.locales));
	}

	computePreferredLocaleList() {
		const {
			manifest: { i18n },
			request,
		} = this;
		if (!i18n) return;
		return (this.#preferredLocaleList ??= computePreferredLocaleListUtil(request, i18n.locales));
	}

	/**
	 * Lazily loads the route's component module. Returns the cached
	 * instance if already loaded. The promise is cached so concurrent
	 * callers share the same load.
	 */
	async loadComponentInstance(): Promise<ComponentInstance> {
		if (this.componentInstance) return this.componentInstance;
		if (this.#componentInstancePromise) return this.#componentInstancePromise;

		this.#componentInstancePromise = getEnvironment(this.manifest)
			.getComponentByRoute(this.manifest, this.routeData!)
			.then((mod) => {
				this.componentInstance = mod;
				return mod;
			});
		return this.#componentInstancePromise;
	}

	/**
	 * Registers a context provider under the given key. Handlers call
	 * this to contribute values to the request context (e.g. sessions).
	 * The `create` factory is called lazily on the first `resolve(key)`.
	 */
	provide<T>(key: string, provider: ContextProvider<T>): void {
		(this.#providers ??= new Map()).set(key, provider as ContextProvider<unknown>);
	}

	/**
	 * Lazily resolves a provider registered under `key`. Calls
	 * `provider.create()` on first access and caches the result.
	 * Returns `undefined` if no provider was registered for the key.
	 */
	resolve<T>(key: string): T | undefined {
		if (this.#providersResolvedValues?.has(key)) {
			return this.#providersResolvedValues.get(key) as T;
		}
		const provider = this.#providers?.get(key);
		if (!provider) return undefined;
		const value = provider.create();
		(this.#providersResolvedValues ??= new Map()).set(key, value);
		return value as T;
	}

	/**
	 * Runs all registered `finalize` callbacks. Should be called after
	 * the response is produced, typically in a `finally` block.
	 *
	 * Returns synchronously (no promise allocation) when nothing needs
	 * finalizing — important for the hot path where sessions are not used.
	 */
	finalizeAll(): Promise<void> | void {
		// Fast path: nothing to finalize.
		if (!this.#providersResolvedValues || this.#providersResolvedValues.size === 0) return;

		let chain: Promise<void> | undefined;
		for (const [key, provider] of this.#providers!) {
			if (provider.finalize && this.#providersResolvedValues.has(key)) {
				const result = provider.finalize(this.#providersResolvedValues.get(key));
				if (result) {
					chain = chain ? chain.then(() => result) : result;
				}
			}
		}
		return chain;
	}

	/**
	 * Adds lazy getters to `target` for each registered provider key.
	 * Used by context creation (APIContext, Astro global) so that
	 * provider values like `session` and `cache` appear as properties
	 * without hard-coding the keys.
	 *
	 * Always defines a `session` getter (returning `undefined` when no
	 * provider is registered) so `ctx.session` / `Astro.session` is a
	 * present property regardless of whether the sessions handler was
	 * included in the pipeline.
	 */
	defineProviderGetters(target: Record<string, any>): void {
		const state = this;
		if (this.#providers) {
			for (const key of this.#providers.keys()) {
				Object.defineProperty(target, key, {
					get: () => state.resolve(key),
					enumerable: true,
					configurable: true,
				});
			}
		}
		// Ensure `session` is always a defined property even when the
		// sessions handler is not part of the pipeline. Warns once on
		// access so users know they need to configure session storage.
		if (!this.#providers?.has('session')) {
			let warned = false;
			Object.defineProperty(target, 'session', {
				get() {
					if (!warned) {
						warned = true;
						state.logger.warn(
							'session',
							'`Astro.session` was accessed but no session storage is configured. ' +
								'Either configure the storage manually or use an adapter that provides session storage. ' +
								'For more information, see https://docs.astro.build/en/guides/sessions/',
						);
					}
					return undefined;
				},
				enumerable: true,
				configurable: true,
			});
		}
	}

	/**
	 * Resolves the route to use for this request and stores it on
	 * `this.routeData`. If the adapter (or the dev server) provided a
	 * `routeData` via render options it's already set and this is a
	 * no-op. Otherwise we use the app's synchronous route matcher and
	 * fall back to a `404.astro` route so middleware can still run.
	 *
	 * Called eagerly from the constructor so individual handlers
	 * (actions, pages, middleware, etc.) always see a resolved route
	 * without the caller needing an extra setup step.
	 *
	 * Once routeData is known, finalizes `this.pathname`: in dev, if the
	 * matched route has no `.html` extension, strip `.html` / `/index.html`
	 * suffixes so the rendering pipeline sees the canonical pathname.
	 */
	/**
	 * Strip `.html` / `/index.html` suffixes from the pathname so the
	 * rendering pipeline sees the canonical route path. Only applies to
	 * page routes where `.html` is framework-injected. Endpoint routes
	 * preserve `.html` because any such suffix is user-provided (e.g.
	 * from `getStaticPaths` params). Skipped when the matched route
	 * itself has an `.html` extension in its definition.
	 */
	#stripHtmlExtension(): void {
		if (
			this.routeData &&
			this.routeData.type === 'page' &&
			!routeHasHtmlExtension(this.routeData)
		) {
			const original = this.pathname;
			// Flat prerender requests append .html to the slug itself. Only the root
			// page gets a synthetic index.html in getUrlForPath().
			const flatIndex =
				original.endsWith('/index.html') &&
				this.routeData.prerender &&
				(this.manifest.buildFormat === 'file' ||
					(this.manifest.buildFormat === 'preserve' && !this.routeData.isIndex)) &&
				getEnvironment(this.manifest).runtimeMode === 'production' &&
				!(original === '/index.html' && this.routeData.pattern.test('/'));
			this.pathname = flatIndex
				? original.slice(0, -'.html'.length)
				: original.replace(/\/index\.html$/, '/').replace(/\.html$/, '');
			// Route patterns are compiled with the configured trailing slash, so a
			// pathname left without one after stripping `.html` no longer matches its
			// own route and yields no params.
			if (
				this.manifest.trailingSlash === 'always' &&
				this.pathname !== '' &&
				!this.pathname.endsWith('/')
			) {
				this.pathname += '/';
			}
			// Restore only when normalization invalidates a route that matched the original pathname.
			// Error routes can be selected as fallbacks without matching either pathname.
			// https://github.com/withastro/astro/issues/17827
			if (
				this.pathname !== original &&
				this.routeData.pattern.test(original) &&
				!this.routeData.pattern.test(this.pathname)
			) {
				this.pathname = original;
			}
		}
	}

	#resolveRouteData(): void {
		// Fast path: routeData was provided via render options (build, dev
		// with adapter).
		if (this.routeData) {
			this.#stripHtmlExtension();
			return;
		}

		// this.pathname is already fully decoded by #computePathname
		// (which iteratively decodes all encoding levels), so no
		// additional decoding is needed here.
		const matched = matchRoute(this.manifest, this.pathname);
		// In production SSR, prerendered routes are served as static files
		// by the hosting layer and should not be rendered by the app.
		// When the first match is a prerendered *dynamic* route, try to find
		// a non-prerendered route that can serve this path. Dynamic prerendered
		// routes only cover their specific static paths, so an SSR route with
		// the same pattern should handle all other URLs.
		if (matched && matched.prerender && this.manifest.serverLike) {
			if (matched.params.length > 0) {
				const allMatches = matchAllRoutes(this.manifest, this.pathname);
				this.routeData = allMatches.find((r) => !r.prerender);
			} else {
				this.routeData = undefined;
			}
		} else {
			this.routeData = matched;
		}
		this.logger.debug('router', 'Astro matched the following route for ' + this.request.url);
		this.logger.debug('router', 'RouteData:\n' + this.routeData);

		// Fall back to a 404 route so middleware can still run.
		if (!this.routeData) {
			const custom404 = getCustom404Route(getRouteTable(this.manifest));
			// Only use SSR 404 routes here. Prerendered 404 pages are already
			// built to static HTML, so the pipeline can't render them at
			// runtime. Leaving routeData unset lets the error handler serve
			// the pre-built page from disk instead.
			if (custom404 && !custom404.prerender) {
				this.routeData = custom404;
			}
		}
		if (!this.routeData) {
			this.logger.debug('router', "Astro hasn't found routes that match " + this.request.url);
			this.logger.debug('router', "Here's the available routes:\n", getRouteTable(this.manifest));
			return;
		}
		this.#stripHtmlExtension();
	}

	/**
	 * Strips the manifest's base from a normalized request pathname and prepends
	 * a forward slash.
	 *
	 * Mirrors `BaseApp.removeBase`: the router matches against this stripped path
	 * while middleware reads the un-stripped `context.url.pathname`, so both must
	 * strip the base identically.
	 */
	#computePathname(normalizedPathname: string): string {
		return prependForwardSlash(stripRequestBase(normalizedPathname, this.manifest.base));
	}

	/**
	 * Decodes and normalizes the public request pathname before deriving the
	 * separate pathname used for route matching.
	 */
	#normalizePathname(pathname: string): string {
		try {
			pathname = validateAndDecodePathname(pathname);
		} catch {
			// The path was encoded too many times to fully decode, or is not
			// valid percent-encoded UTF-8. Mark it so the handler can reject the
			// request with a 400 before middleware or routing run, instead of
			// working with a half-decoded or undecoded path.
			this.invalidEncoding = true;
		}
		return collapseDuplicateSlashes(pathname);
	}

	/**
	 * Reads X-Forwarded-Proto, X-Forwarded-Host, and X-Forwarded-Port
	 * from the request headers, validates them against the manifest's
	 * `allowedDomains`, and updates `this.url` accordingly. Also resolves
	 * `clientAddress` from X-Forwarded-For when the host is trusted.
	 *
	 * Only called when `allowedDomains` is configured — without it,
	 * forwarded headers are never trusted.
	 */
	#applyForwardedHeaders(): void {
		const headers = this.request.headers;
		const allowedDomains = this.manifest.allowedDomains;

		const validated = validateForwardedHeaders(
			getFirstForwardedValue(headers.get('x-forwarded-proto') ?? undefined),
			getFirstForwardedValue(headers.get('x-forwarded-host') ?? undefined),
			getFirstForwardedValue(headers.get('x-forwarded-port') ?? undefined),
			allowedDomains,
			{ protocol: this.url.protocol.slice(0, -1), host: this.url.host },
		);

		// Nothing validated — nothing to apply.
		if (!validated.protocol && !validated.host && !validated.port) return;

		if (validated.protocol) {
			this.url.protocol = validated.protocol + ':';
		}
		if (validated.host) {
			// The validated host may include a port (e.g. "example.com:8080"). Parse it with the URL
			// parser rather than splitting the string, so the hostname and port applied here are the
			// ones that were validated. Without a port, the default port for the protocol is used.
			const forwardedUrl = new URL(`${this.url.protocol}//${validated.host}`);
			this.url.hostname = forwardedUrl.hostname;
			this.url.port = forwardedUrl.port;
		}
		if (validated.port) {
			this.url.port = validated.port;
		}

		// Trust X-Forwarded-For only when the host was validated, meaning
		// the request arrived through a trusted proxy.
		const hostTrusted = validated.host !== undefined;
		if (hostTrusted && !this.clientAddress) {
			const forwardedFor = getFirstForwardedValue(
				this.request.headers.get('x-forwarded-for') ?? undefined,
			);
			if (forwardedFor) {
				this.clientAddress = forwardedFor;
			}
		}

		// Reconstruct the Request with the resolved URL so that
		// request.url stays in sync with this.url. Request.url is a
		// readonly string, so we must create a new Request object. The
		// constructor carries over method, headers, body (incl. stream +
		// duplex) and signal from the original request. Symbols are not
		// carried over, and don't need to be: nothing resolves anything off
		// the request — static data comes from `this.manifest`, and render
		// options were already captured in the constructor before this
		// reconstruction runs.
		this.request = new Request(this.url, this.request);
	}

	/**
	 * Returns the resolved `props` for this render, computing them lazily
	 * from the route + component module on first access. If the
	 * `initialProps` already carries user-supplied props (e.g. the
	 * container API) those are used verbatim.
	 */
	async getProps(): Promise<APIContext['props']> {
		if (this.props !== null) return this.props;
		if (Object.keys(this.initialProps).length > 0) {
			this.props = this.initialProps;
			return this.props;
		}
		const mod = await this.loadComponentInstance();
		this.props = await getProps({
			mod,
			routeData: this.routeData!,
			routeCache: getRouteCache(this.manifest),
			pathname: this.pathname,
			logger: this.logger,
			serverLike: this.manifest.serverLike,
			base: this.manifest.base,
			trailingSlash: this.manifest.trailingSlash,
		});
		return this.props;
	}

	/**
	 * Returns the `ActionAPIContext` for this render, creating it lazily.
	 * Used by middleware, actions, and page dispatch.
	 */
	getActionAPIContext(): ActionAPIContext {
		if (this.actionApiContext !== null) return this.actionApiContext;

		const state = this;

		const ctx = {
			get cookies() {
				return state.cookies;
			},
			routePattern: this.routeData!.route,
			isPrerendered: this.routeData!.prerender,
			get clientAddress() {
				return state.getClientAddress();
			},
			get currentLocale() {
				return state.computeCurrentLocale();
			},
			generator: ASTRO_GENERATOR,
			get locals() {
				return state.locals;
			},
			set locals(_) {
				throw new AstroError(AstroErrorData.LocalsReassigned);
			},
			// SAFETY: getActionAPIContext is only called after route resolution,
			// so routeData is always set and the params getter always returns a value.
			params: this.params!,
			get preferredLocale() {
				return state.computePreferredLocale();
			},
			get preferredLocaleList() {
				return state.computePreferredLocaleList();
			},
			request: this.request,
			site: getSite(this.manifest),
			url: this.url,
			get originPathname() {
				return getOriginPathname(state.request);
			},
			get csp() {
				return state.getCsp();
			},
			get logger(): APIContext['logger'] {
				return astroToRuntimeLogger(state.logger);
			},
		};

		// Dynamically add lazy getters for each registered provider.
		// This is how ctx.session, ctx.cache, etc. are populated without
		// FetchState hard-coding the provider keys.
		this.defineProviderGetters(ctx);

		this.actionApiContext = ctx as ActionAPIContext;
		return this.actionApiContext;
	}

	/**
	 * Returns the `APIContext` for this render, creating it lazily from
	 * the memoized props + action context.
	 *
	 * Called before `getProps()` has resolved, the context carries
	 * `props: null` and is not memoized; the next call after `getProps()`
	 * fills in `props` on the same object. Callers that read `props`
	 * must await `getProps()` first.
	 */
	getAPIContext(): APIContext {
		if (this.apiContext !== null) return this.apiContext;

		const actionApiContext = this.getActionAPIContext();
		const state = this;

		const redirect = (path: string, status = 302) =>
			new Response(null, { status, headers: { Location: path } });

		const rewrite = async (reroutePayload: RewritePayload) => {
			return await state.rewrite(reroutePayload);
		};

		(actionApiContext as any)[fetchStateSymbol] = this;

		const apiContext = Object.assign(actionApiContext, {
			props: this.props!,
			redirect,
			rewrite,
			getActionResult: createGetActionResult(actionApiContext.locals),
			callAction: createCallAction(actionApiContext),
		});
		// A composable handler such as `actions()` can run before anything has
		// awaited `getProps()`. Memoizing only resolved props lets the next call
		// copy them onto the same context object (#18229).
		if (this.props !== null) this.apiContext = apiContext;
		return apiContext;
	}

	/**
	 * Invalidates the cached `APIContext` so the next `getAPIContext()`
	 * call re-derives it from the (possibly mutated) state. Used
	 * after an in-flight rewrite swaps the route / request / params.
	 */
	invalidateContexts(): void {
		this.props = null;
		this.actionApiContext = null;
		this.apiContext = null;
	}

	/**
	 * Drops the current SSR result and any queued CSP operations. Used when
	 * a user-triggered rewrite re-runs middleware, so the second pass queues
	 * its `context.csp` calls against the render of the new route.
	 */
	resetRenderResult(): void {
		this.result = undefined;
		this.#pendingCspOperations = [];
	}

	resetResponseMetadata(): void {
		this.responseRouteType = undefined;
		this.skipErrorReroute = false;
	}
}
