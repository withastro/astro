import {
	type AstroComponentFactory,
	type ComponentSlots,
	markHTMLString,
	renderComponent,
	renderTemplate,
} from '@astrojs/runtime/server';
import { isAstroComponentFactory } from '@astrojs/runtime/_internal/server/render/astro/factory.js';
import { createSlotValueFromString } from '@astrojs/runtime/_internal/server/render/slot.js';
import type { ComponentInstance, RoutesList } from '../../../index.js';
import type { RouteData } from '../../../index.js';
import type { RouterConfig } from '../../../config.js';
import type { SSRManifest } from '../app/types.js';
import { decryptString } from '@astrojs/runtime/_internal/core/encryption.js';
import { BodySizeLimitError, readBodyWithLimit } from '../request-body.js';
import { getPattern } from '../routing/pattern.js';

export const SERVER_ISLAND_COMPONENT = '_server-islands.astro';

type ConfigFields = Pick<RouterConfig, 'base' | 'trailingSlash' | 'serverIslands'>;

export function getServerIslandRoute(prefix: string) {
	return `${prefix}[name]`;
}

function getServerIslandRouteData(config: ConfigFields) {
	const segments = [
		...config.serverIslands.routePrefix
			.slice(1, -1)
			.split('/')
			.map((content) => [{ content, dynamic: false, spread: false }]),
		[{ content: 'name', dynamic: true, spread: false }],
	];
	const route: RouteData = {
		type: 'page',
		component: SERVER_ISLAND_COMPONENT,
		params: ['name'],
		segments,
		pattern: getPattern(segments, config.base, config.trailingSlash),
		prerender: false,
		isIndex: false,
		fallbackRoutes: [],
		route: getServerIslandRoute(config.serverIslands.routePrefix),
		origin: 'internal',
		distURL: [],
	};
	return route;
}

export function injectServerIslandRoute(config: ConfigFields, routeManifest: RoutesList) {
	routeManifest.routes.unshift(getServerIslandRouteData(config));
}

export type RenderOptions = {
	encryptedComponentExport: string;
	encryptedProps: string;
	encryptedSlots: string;
};

function badRequest(reason: string) {
	return new Response(null, {
		status: 400,
		statusText: 'Bad request: ' + reason,
	});
}

const DEFAULT_BODY_SIZE_LIMIT = 1024 * 1024; // 1MB

export async function getRequestData(
	request: Request,
	bodySizeLimit: number = DEFAULT_BODY_SIZE_LIMIT,
): Promise<Response | RenderOptions> {
	switch (request.method) {
		case 'GET': {
			const url = new URL(request.url);
			const params = url.searchParams;

			if (!params.has('s') || !params.has('e') || !params.has('p')) {
				return badRequest('Missing required query parameters.');
			}

			const encryptedSlots = params.get('s')!;
			return {
				encryptedComponentExport: params.get('e')!,
				encryptedProps: params.get('p')!,
				encryptedSlots,
			};
		}
		case 'POST': {
			try {
				const body = await readBodyWithLimit(request, bodySizeLimit);
				const raw = new TextDecoder().decode(body);
				const data = JSON.parse(raw);

				// Validate that slots is not plaintext
				if (Object.hasOwn(data, 'slots') && typeof data.slots === 'object') {
					return badRequest('Plaintext slots are not allowed. Slots must be encrypted.');
				}

				// Validate that componentExport is not plaintext
				if (Object.hasOwn(data, 'componentExport') && typeof data.componentExport === 'string') {
					return badRequest(
						'Plaintext componentExport is not allowed. componentExport must be encrypted.',
					);
				}

				return data as RenderOptions;
			} catch (e) {
				if (e instanceof BodySizeLimitError) {
					return new Response(null, {
						status: 413,
						statusText: e.message,
					});
				}
				if (e instanceof SyntaxError) {
					return badRequest('Request format is invalid.');
				}
				throw e;
			}
		}
		default: {
			// Method not allowed: https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/405
			return new Response(null, { status: 405 });
		}
	}
}

export function createEndpoint(manifest: SSRManifest) {
	const page: AstroComponentFactory = async (result) => {
		const params = result.params;
		if (!params.name) {
			return new Response(null, {
				status: 400,
				statusText: 'Bad request',
			});
		}
		const componentId = params.name;

		// Get the request data from the body or search params
		const data = await getRequestData(result.request, manifest.serverIslandBodySizeLimit);
		// probably error
		if (data instanceof Response) {
			return data;
		}

		const serverIslandMappings = await manifest.serverIslandMappings?.();
		const serverIslandMap = await serverIslandMappings?.serverIslandMap;
		let imp = serverIslandMap?.get(componentId);
		if (!imp) {
			return new Response(null, {
				status: 404,
				statusText: 'Not found',
			});
		}

		const key = await manifest.key;

		// Decrypt componentExport
		let componentExport: string;
		try {
			componentExport = await decryptString(
				key,
				data.encryptedComponentExport,
				`export:${componentId}`,
			);
		} catch (_e) {
			return badRequest('Encrypted componentExport value is invalid.');
		}

		const encryptedProps = data.encryptedProps;
		let props = {};

		if (encryptedProps !== '') {
			try {
				const propString = await decryptString(key, encryptedProps, `props:${componentId}`);
				props = JSON.parse(propString);
			} catch (_e) {
				return badRequest('Encrypted props value is invalid.');
			}
		}

		// Decrypt slots
		let decryptedSlots: Record<string, any> = {};

		const encryptedSlots = data.encryptedSlots;

		if (encryptedSlots !== '') {
			try {
				const slotsString = await decryptString(key, encryptedSlots, `slots:${componentId}`);
				decryptedSlots = JSON.parse(slotsString);
			} catch (_e) {
				return badRequest('Encrypted slots value is invalid.');
			}
		}

		const componentModule = await imp();
		let Component = (componentModule as any)[componentExport];

		const slots: ComponentSlots = {};
		for (const prop in decryptedSlots) {
			slots[prop] = createSlotValueFromString(decryptedSlots[prop]);
		}

		// Prevent server islands from being indexed
		result.response.headers.set('X-Robots-Tag', 'noindex');

		// Wrap Astro components so we can set propagation to
		// `self` which is needed to force the runtime to wait
		// on the component before sending out the response headers.
		// This allows the island to set headers (cookies).
		if (isAstroComponentFactory(Component)) {
			const ServerIsland = Component;
			Component = function (this: typeof ServerIsland, ...args: Parameters<typeof ServerIsland>) {
				return ServerIsland.apply(this, args);
			};
			Object.assign(Component, ServerIsland);
			Component.propagation = 'self';
		}

		// Server island modules are selected at runtime, outside the static propagation graph.
		// Mark this route as propagating so async slots register head assets before streaming.
		// https://github.com/withastro/astro/issues/17870
		result._metadata.routeHasPropagation = true;
		const renderPropagatedHead = () => markHTMLString(result._metadata.extraHead.join(''));
		return renderTemplate`${renderPropagatedHead}${renderComponent(result, 'Component', Component, props, slots)}`;
	};

	page.isAstroComponentFactory = true;

	const instance: ComponentInstance = {
		default: page,
		partial: true,
	};

	return instance;
}
