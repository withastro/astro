import { isRemoteAllowed } from '@astrojs/internal-helpers/remote';
import { time, timedVisitorPlugins } from '@astrojs/internal-helpers/timings';
import {
	defaultExcludeLanguages,
	markdownConfigDefaults,
	syntaxHighlightDefaults,
} from '@astrojs/internal-helpers/markdown';
import Slugger from 'github-slugger';
import type {
	Features,
	HastNode,
	HastPluginDefinition,
	HastPluginEntry,
	HastPluginList,
	MdastContent,
	MdastPluginDefinition,
	MdastPluginEntry,
	MdastPluginList,
	MdastVisitorContext,
} from 'satteri';
import { createShikiHighlighter } from '@astrojs/internal-helpers/shiki';
import type { AnyCollectionMetadata } from '@astrojs/internal-helpers/collections';
import type {
	AstroMarkdownOptions,
	MarkdownHeading,
	MarkdownRenderer,
} from '@astrojs/internal-helpers/markdown';

type HighlightFn = (code: string, lang: string, meta?: string) => Promise<HastNode>;

declare module 'satteri' {
	interface DataMap {
		astro: SatteriAstroData;
	}
}

export interface SatteriAstroData {
	frontmatter: Record<string, any>;
	/** The content collection of the entry being rendered, when Astro knows it. */
	collection?: AnyCollectionMetadata;
	headings: MarkdownHeading[];
	localImagePaths: Set<string>;
	remoteImagePaths: Set<string>;
}

let satteri: typeof import('satteri') | undefined;

// Loaded lazily so the Sätteri Rust/WASM binary isn't pulled in unless the
// Sätteri processor actually runs.
async function loadSatteri(): Promise<typeof import('satteri')> {
	satteri ??= await import('satteri');
	return satteri;
}

interface CollectImagesState {
	definitions: Map<string, string>;
	images: Array<string | { identifier: string }>;
}

export function createCollectImagesPlugin(
	image: AstroMarkdownOptions['image'] = {},
): MdastPluginDefinition {
	const domains = image?.domains ?? [];
	const remotePatterns = image?.remotePatterns ?? [];
	const statesByData = new WeakMap<object, CollectImagesState>();

	function collect(url: string | null | undefined, ctx: MdastVisitorContext) {
		if (!url) return;
		const decodedUrl = decodeURI(url);
		const astro = ctx.data.astro;
		if (URL.canParse(decodedUrl)) {
			if (isRemoteAllowed(decodedUrl, { domains, remotePatterns })) {
				astro?.remoteImagePaths.add(decodedUrl);
			}
		} else if (!decodedUrl.startsWith('/')) {
			astro?.localImagePaths.add(decodedUrl);
		}
	}

	function getState(ctx: MdastVisitorContext): CollectImagesState {
		let state = statesByData.get(ctx.data);
		if (!state) {
			state = { definitions: new Map(), images: [] };
			statesByData.set(ctx.data, state);
		}
		return state;
	}

	return {
		name: 'collect-images',
		definition(node, ctx) {
			if (!node.url) return;
			const definitions = getState(ctx).definitions;
			// CommonMark resolves duplicate identifiers to their first definition.
			if (!definitions.has(node.identifier)) {
				definitions.set(node.identifier, node.url);
			}
		},
		image(node, ctx) {
			getState(ctx).images.push(node.url);
		},
		imageReference(node, ctx) {
			// Definitions can appear after the image that uses them, so resolve in `after`.
			getState(ctx).images.push({ identifier: node.identifier });
		},
		after(_root, ctx) {
			const state = statesByData.get(ctx.data);
			if (!state) return;
			statesByData.delete(ctx.data);
			for (const entry of state.images) {
				collect(typeof entry === 'string' ? entry : state.definitions.get(entry.identifier), ctx);
			}
		},
	};
}

/**
 * Turns text directives that no plugin claimed (no `data.hName`) back into
 * their source text, e.g. `:name[label]{key="value"}`. Without this, Sätteri
 * renders unclaimed directives as nothing, so ordinary text such as `12:30`
 * loses everything after the colon when `features.directive` is enabled.
 * See https://github.com/withastro/astro/issues/18804
 */
export function createRestoreTextDirectivesPlugin(): MdastPluginDefinition {
	return {
		name: 'restore-text-directives',
		textDirective(node, ctx) {
			if ((node.data as { hName?: string } | undefined)?.hName) return;
			const parts: MdastContent[] = [{ type: 'text', value: `:${node.name}` }];
			if (node.children.length) {
				parts.push({ type: 'text', value: '[' }, ...node.children, { type: 'text', value: ']' });
			}
			const attributes = Object.entries(node.attributes ?? {}).map(([key, value]) =>
				value ? `${key}="${value}"` : key,
			);
			if (attributes.length) {
				parts.push({ type: 'text', value: `{${attributes.join(' ')}}` });
			}
			ctx.replaceNode(node, parts);
		},
	};
}

function resolveFrontmatterExpression(
	expr: string,
	frontmatter: Record<string, any>,
): string | undefined {
	if (!expr.startsWith('frontmatter.') && !expr.startsWith('frontmatter[')) return undefined;

	const pathStr = expr.slice('frontmatter'.length);
	const parts: string[] = [];
	const pathRegex = /\.(\w+)|\[(\d+)\]|\["([^"]+)"\]|\['([^']+)'\]/g;
	let match;
	while ((match = pathRegex.exec(pathStr)) !== null) {
		parts.push(match[1] ?? match[2] ?? match[3] ?? match[4]);
	}

	if (parts.length === 0) return undefined;

	let value: any = frontmatter;
	for (const key of parts) {
		if (value == null || typeof value !== 'object') return undefined;
		value = value[key];
	}

	return typeof value === 'string' ? value : undefined;
}

export function collectHastText(
	node: HastNode,
	frontmatter: Record<string, any> | undefined,
): string {
	let text = '';
	if (node.type === 'mdxFlowExpression' || node.type === 'mdxTextExpression') {
		if (node.value != null && frontmatter) {
			const resolved = resolveFrontmatterExpression(node.value.trim(), frontmatter);
			text += resolved ?? node.value;
		}
	} else if ('value' in node && node.value != null) {
		text += node.value;
	}
	if ('children' in node && node.children) {
		for (const child of node.children) {
			text += collectHastText(child as HastNode, frontmatter);
		}
	}
	return text;
}

export function createHeadingIdsPlugin(): HastPluginEntry {
	return () => {
		const slugger = new Slugger();
		// Collect headings in a separate array so we can make this idempotent
		const headings: MarkdownHeading[] = [];
		return {
			name: 'heading-ids',
			element: {
				filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
				visit(node, ctx) {
					const astro = ctx.data.astro;
					const rawText = ctx.textContent(node);
					const text = rawText.includes('frontmatter')
						? collectHastText(node, astro?.frontmatter ?? {})
						: rawText;
					const existingId = node.properties?.id;
					const slug = typeof existingId === 'string' ? existingId : slugger.slug(text);
					const depth = Number.parseInt(node.tagName[1], 10);
					headings.push({ depth, slug, text });
					if (astro) astro.headings = headings;
					if (typeof existingId !== 'string') {
						ctx.setProperty(node, 'id', slug);
					}
				},
			},
		};
	};
}

const HAST_PRESERVED_PROPERTIES = new Set(['className', 'htmlFor']);

/** Tags <img> with `__ASTRO_IMAGE_` for astro's vite-plugin-markdown to replace with the processed image's attributes. */
export function createImageMarkerPlugin(): HastPluginDefinition {
	const indexBySrc = new Map<string, number>();
	return {
		name: 'image-marker',
		element: {
			filter: ['img'],
			visit(node, ctx) {
				const props = (node.properties ?? {}) as Record<string, unknown>;
				const rawSrc = typeof props.src === 'string' ? props.src : undefined;
				if (!rawSrc) return;
				const src = decodeURI(rawSrc);

				const astro = ctx.data.astro;
				const isLocal = astro?.localImagePaths.has(src) ?? false;
				const isRemote = !isLocal && (astro?.remoteImagePaths.has(src) ?? false);
				if (!isLocal && !isRemote) return;

				const { src: _src, ...rest } = props;
				const index = indexBySrc.get(rawSrc) ?? 0;
				indexBySrc.set(rawSrc, index + 1);

				const imageProperties: Record<string, unknown> = { ...rest, src, index };
				if (isRemote && !('width' in props) && !('height' in props)) {
					imageProperties.inferSize = true;
				}

				ctx.setProperty(node, '__ASTRO_IMAGE_', JSON.stringify(imageProperties));
				for (const key of Object.keys(rest)) {
					if (!HAST_PRESERVED_PROPERTIES.has(key)) {
						ctx.setProperty(node, key, null);
					}
				}
				ctx.setProperty(node, 'src', null);
			},
		},
	};
}

export function createHighlightPlugin(
	highlight: HighlightFn,
	excludeLangs: string[] | undefined,
): HastPluginDefinition {
	return {
		name: 'highlight',
		element: {
			filter: ['pre'],
			visit(node, ctx) {
				const codeChild = node.children?.find(
					(c: HastNode) => c.type === 'element' && c.tagName === 'code',
				) as HastNode | undefined;
				if (!codeChild || codeChild.type !== 'element') return;

				const languageClass = Array.isArray(codeChild.properties?.className)
					? codeChild.properties.className.find(
							(className) => typeof className === 'string' && className.startsWith('language-'),
						)
					: undefined;
				const lang =
					(codeChild.data as any)?.lang ?? languageClass?.slice('language-'.length) ?? 'plaintext';
				const meta = (codeChild.data as any)?.meta ?? undefined;

				if (
					(excludeLangs && excludeLangs.includes(lang)) ||
					defaultExcludeLanguages.includes(lang)
				) {
					return;
				}

				const code = ctx.textContent(codeChild).replace(/\n$/, '');
				return time('highlight', lang, () => highlight(code, lang, meta));
			},
		},
	};
}

export interface SatteriMarkdownProcessorOptions extends AstroMarkdownOptions {
	mdastPlugins?: MdastPluginList;
	hastPlugins?: HastPluginList;
	features?: Features;
}

/**
 * Build the highlighter for the Sätteri pipeline, or `undefined` when syntax
 * highlighting is disabled. Shiki and Prism both resolve to a `HighlightFn`
 * that turns a code block into a `<pre>` hast element. Returning real hast
 * (rather than a raw HTML string) keeps the `<pre>` addressable by the MDX
 * pipeline, so `components.pre` overrides still apply to highlighted blocks.
 */
export async function createHighlightFn(
	syntaxHighlight: AstroMarkdownOptions['syntaxHighlight'],
	shikiConfig: AstroMarkdownOptions['shikiConfig'] | undefined,
): Promise<HighlightFn | undefined> {
	const syntaxHighlightType =
		typeof syntaxHighlight === 'string'
			? syntaxHighlight
			: syntaxHighlight
				? syntaxHighlight.type
				: undefined;

	if (syntaxHighlightType === 'shiki') {
		const hl = await createShikiHighlighter({
			langs: shikiConfig?.langs,
			theme: shikiConfig?.theme,
			themes: shikiConfig?.themes,
			langAlias: shikiConfig?.langAlias,
		});
		return (code, lang, meta) =>
			hl
				.codeToHast(code, lang, {
					meta,
					wrap: shikiConfig?.wrap,
					defaultColor: shikiConfig?.defaultColor,
					transformers: shikiConfig?.transformers,
				})
				.then((root) => root.children[0] as HastNode);
	}

	if (syntaxHighlightType === 'prism') {
		const { runHighlighterWithAstro } = await import('@astrojs/prism/dist/highlighter');
		const { htmlToHast } = await loadSatteri();
		return async (code, lang) => {
			const { html, classLanguage } = await runHighlighterWithAstro(lang, code);
			const className = escapeAttribute(classLanguage);
			const pre = `<pre class="${className}" data-language="${escapeAttribute(lang)}"><code class="${className}">${html}</code></pre>`;
			const tree = htmlToHast(pre, { fragment: true });
			return ('children' in tree ? tree.children[0] : undefined) as HastNode;
		};
	}

	return undefined;
}

export async function createSatteriMarkdownProcessor(
	opts?: SatteriMarkdownProcessorOptions,
): Promise<MarkdownRenderer> {
	const s = await loadSatteri();

	const {
		syntaxHighlight = syntaxHighlightDefaults,
		shikiConfig = markdownConfigDefaults.shikiConfig,
		gfm = markdownConfigDefaults.gfm,
		smartypants = markdownConfigDefaults.smartypants,
		mdastPlugins: userMdastPlugins = [],
		hastPlugins: userHastPlugins = [],
		features: userFeatures,
	} = opts ?? {};

	const highlightFn = await createHighlightFn(syntaxHighlight, shikiConfig);

	const syntaxHighlightExcludeLangs =
		typeof syntaxHighlight === 'object' ? syntaxHighlight.excludeLangs : undefined;

	return {
		async render(content, renderOpts) {
			const astro: SatteriAstroData = {
				frontmatter: renderOpts?.frontmatter ?? {},
				collection: renderOpts?.collection,
				headings: [],
				localImagePaths: new Set(),
				remoteImagePaths: new Set(),
			};

			// Collect last so image-URL rewrites by user plugins are captured.
			const allMdastPlugins: MdastPluginEntry[] = [
				...userMdastPlugins,
				createRestoreTextDirectivesPlugin(),
				createCollectImagesPlugin(opts?.image),
			];

			const hastPlugins: HastPluginEntry[] = [];
			if (highlightFn) {
				hastPlugins.push(createHighlightPlugin(highlightFn, syntaxHighlightExcludeLangs));
			}
			hastPlugins.push(...userHastPlugins);
			hastPlugins.push(createImageMarkerPlugin());
			hastPlugins.push(createHeadingIdsPlugin());

			const { html, data } = await time(
				'markdown-file',
				String(renderOpts?.fileURL ?? 'unknown'),
				() =>
					s.markdownToHtml(content, {
						mdastPlugins: timedVisitorPlugins('markdown-plugin', allMdastPlugins),
						hastPlugins: timedVisitorPlugins('markdown-plugin', hastPlugins),
						features: {
							gfm: gfm !== false,
							smartPunctuation: smartypants !== false,
							...userFeatures,
						},
						fileURL: renderOpts?.fileURL,
						data: { astro },
					}),
			);

			// Read the returned bag, not the seeded reference, so a plugin that replaces
			// `ctx.data.astro` wholesale is honored.
			const result = data.astro;
			return {
				code: html,
				metadata: {
					headings: result?.headings ?? [],
					localImagePaths: result ? Array.from(result.localImagePaths) : [],
					remoteImagePaths: result ? Array.from(result.remoteImagePaths) : [],
					frontmatter: result?.frontmatter ?? {},
				},
			};
		},
	};
}

function escapeAttribute(value: string) {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}
