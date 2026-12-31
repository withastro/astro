import type { RendererContext } from './types.js';

type Context = {
	id: string;
	c: number;
	/** Style dedupe keys already emitted into an island on this page render. */
	styles: Set<string>;
	/**
	 * Solid request event for this page render (`getRequestEvent()`), shared
	 * across islands so server functions called during SSR see one `locals`.
	 */
	event?: { request: Request; locals: Record<string, unknown> };
};

const contexts = new WeakMap<RendererContext['result'], Context>();

export function getContext(result: RendererContext['result']): Context {
	if (contexts.has(result)) {
		return contexts.get(result)!;
	}
	let ctx: Context = {
		c: 0,
		styles: new Set<string>(),
		get id() {
			// Solid appends child ids to this prefix without a separator, so the
			// trailing `_` keeps island `s1`'s child `0` apart from island `s10`.
			return 's' + this.c.toString() + '_';
		},
	};
	contexts.set(result, ctx);
	return ctx;
}

export function incrementId(ctx: Context): string {
	let id = ctx.id;
	ctx.c++;
	return id;
}
