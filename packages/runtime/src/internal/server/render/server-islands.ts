import { encryptString, generateCspDigest } from '../../core/encryption.js';
import { resolvePortableKey } from '../../core/portable-key.js';
import type { SSRResult } from '../../../types.js';
import { markHTMLString, stringifyForScript } from '../escape.js';
import { renderChild } from './any.js';
import { createThinHead, type ThinHead } from './astro/head-and-content.js';
import { chunkToString, type RenderDestination } from './common.js';
import { createRenderInstruction } from './instruction.js';
import {
	DEFAULT_SERVER_ISLAND_ROUTE_PREFIX,
	SERVER_ISLAND_START,
} from './server-islands-shared.js';
import { type ComponentSlots, type SlotString, renderSlotToString } from './slot.js';
import { toAttributeString } from './util.js';

const internalProps = new Set([
	'server:component-path',
	'server:component-export',
	'server:component-directive',
	'server:defer',
]);

export function containsServerDirective(props: Record<string | number, any>) {
	return 'server:component-directive' in props;
}

function createSearchParams(
	encryptedComponentExport: string,
	encryptedProps: string,
	slots: string,
) {
	const params = new URLSearchParams();
	params.set('e', encryptedComponentExport);
	params.set('p', encryptedProps);
	params.set('s', slots);
	return params;
}

function isWithinURLLimit(pathname: string, params: URLSearchParams) {
	const url = pathname + '?' + params.toString();
	const chars = url.length;
	// https://chromium.googlesource.com/chromium/src/+/master/docs/security/url_display_guidelines/url_display_guidelines.md#url-length
	return chars < 2048;
}

export class ServerIslandComponent {
	result: SSRResult;
	props: Record<string | number, any>;
	slots: ComponentSlots;
	displayName: string;
	hostId: string | undefined;
	islandContent: string | undefined;
	componentPath: string | undefined;
	componentExport: string | undefined;
	componentId: string | undefined;
	private initPromise: Promise<ThinHead> | undefined;
	constructor(
		result: SSRResult,
		props: Record<string | number, any>,
		slots: ComponentSlots,
		displayName: string,
	) {
		this.result = result;
		this.props = props;
		this.slots = slots;
		this.displayName = displayName;
	}

	/**
	 * Pre-renders the island slots and records its CSP script hashes. Runs once;
	 * later calls (every head-collection pass revisits all propagators) return
	 * the first result.
	 */
	init(): Promise<ThinHead> {
		this.initPromise ??= this.initImpl();
		return this.initPromise;
	}

	private async initImpl(): Promise<ThinHead> {
		const content = await this.getIslandContent();

		if (this.result.cspDestination) {
			this.result._metadata.extraScriptHashes.push(
				await generateCspDigest(SERVER_ISLAND_REPLACER, this.result.cspAlgorithm),
			);
			const contentDigest = await generateCspDigest(content, this.result.cspAlgorithm);
			this.result._metadata.extraScriptHashes.push(contentDigest);
		}

		return createThinHead();
	}
	async render(destination: RenderDestination) {
		const hostId = await this.getHostId();
		const islandContent = await this.getIslandContent();
		destination.write(createRenderInstruction({ type: 'server-island-runtime' }));
		destination.write(`<!--${SERVER_ISLAND_START}-->`);
		// Render the slots
		for (const name in this.slots) {
			if (name === 'fallback') {
				await renderChild(destination, this.slots.fallback(this.result));
			}
		}
		destination.write(
			`<script type="module" data-astro-rerun data-island-id="${hostId}">${islandContent}</script>`,
		);
	}

	getComponentPath(): string {
		if (this.componentPath) {
			return this.componentPath;
		}
		const componentPath = this.props['server:component-path'];
		if (!componentPath) {
			throw new Error(`Could not find server component path`);
		}
		this.componentPath = componentPath;
		return componentPath;
	}

	getComponentExport(): string {
		if (this.componentExport) {
			return this.componentExport;
		}
		const componentExport = this.props['server:component-export'];
		if (!componentExport) {
			throw new Error(`Could not find server component export`);
		}
		this.componentExport = componentExport;
		return componentExport;
	}

	async getHostId() {
		if (!this.hostId) {
			this.hostId = await crypto.randomUUID();
		}
		return this.hostId;
	}

	async getIslandContent() {
		if (this.islandContent) {
			return this.islandContent;
		}

		const componentPath = this.getComponentPath();
		const componentExport = this.getComponentExport();
		const serverIslandNameMap = await this.result.getServerIslandNameMap();
		let componentId = serverIslandNameMap.get(componentPath);
		if (!componentId) {
			// Integrations released before the portable key format embed the build-machine
			// absolute component path, while the map keys are root-relative.
			const found = resolvePortableKey((key) => serverIslandNameMap.has(key), componentPath);
			componentId = found === undefined ? undefined : serverIslandNameMap.get(found);
		}
		if (!componentId) {
			throw new Error(`Could not find server component name ${componentPath}`);
		}

		// Remove internal props
		for (const key of Object.keys(this.props)) {
			if (internalProps.has(key)) {
				delete this.props[key];
			}
		}

		// Render the slots
		const renderedSlots: Record<string, string> = {};
		for (const name in this.slots) {
			if (name !== 'fallback') {
				const content = await renderSlotToString(this.result, this.slots[name]);
				// renderSlotToString returns a SlotString (typed as string) whose
				// `chunks` hold the ordered content stream. Scripts live inline there,
				// so walking it keeps them at their original position in the island
				// response instead of being appended at the end.
				const slotContent = content as unknown as SlotString;
				let slotHtml = '';
				if (slotContent.chunks?.length) {
					for (const part of slotContent.chunks) {
						slotHtml +=
							typeof part === 'string'
								? part
								: part.type === 'script'
									? part.content
									: chunkToString(this.result, part);
					}
				} else {
					slotHtml = content.toString();
				}
				renderedSlots[name] = slotHtml;
			}
		}

		const key = await this.result.key;

		// Encrypt componentExport
		const componentExportEncrypted = await encryptString(
			key,
			componentExport,
			`export:${componentId}`,
		);

		const propsEncrypted =
			Object.keys(this.props).length === 0
				? ''
				: await encryptString(key, JSON.stringify(this.props), `props:${componentId}`);

		// Encrypt slots
		const slotsEncrypted =
			Object.keys(renderedSlots).length === 0
				? ''
				: await encryptString(key, JSON.stringify(renderedSlots), `slots:${componentId}`);

		const hostId = await this.getHostId();
		const base = this.result.base.replace(/\/$/, '');
		const routePrefix = this.result.serverIslandRoutePrefix ?? DEFAULT_SERVER_ISLAND_ROUTE_PREFIX;
		let serverIslandUrl = `${base}${routePrefix}${componentId}${this.result.trailingSlash === 'always' ? '/' : ''}`;

		// Determine if its safe to use a GET request
		const potentialSearchParams = createSearchParams(
			componentExportEncrypted,
			propsEncrypted,
			slotsEncrypted,
		);
		const useGETRequest = isWithinURLLimit(serverIslandUrl, potentialSearchParams);

		if (useGETRequest) {
			serverIslandUrl += '?' + potentialSearchParams.toString();
			this.result._metadata.extraHead.push(
				markHTMLString(
					`<link rel="preload" as="fetch" href="${toAttributeString(serverIslandUrl)}" crossorigin="anonymous">`,
				),
			);
		}

		// Get adapter headers for inline script
		const adapterHeaders = this.result.internalFetchHeaders || {};
		const headersJson = stringifyForScript(adapterHeaders);
		const serverIslandUrlJson = stringifyForScript(serverIslandUrl);

		const method = useGETRequest
			? // GET request
				`const headers = new Headers(${headersJson});
let response = await fetch(${serverIslandUrlJson}, { headers }).catch(() => {});`
			: // POST request
				`let data = {
	encryptedComponentExport: ${stringifyForScript(componentExportEncrypted)},
	encryptedProps: ${stringifyForScript(propsEncrypted)},
	encryptedSlots: ${stringifyForScript(slotsEncrypted)},
};
const headers = new Headers({ 'Content-Type': 'application/json', ...${headersJson} });
let response = await fetch(${serverIslandUrlJson}, {
	method: 'POST',
	body: JSON.stringify(data),
	headers,
}).catch(() => {});`;

		this.islandContent = `${method}replaceServerIsland(${stringifyForScript(hostId)}, response);`;
		return this.islandContent;
	}
}

export const renderServerIslandRuntime = () => {
	return `<script>${SERVER_ISLAND_REPLACER}</script>`;
};

const SERVER_ISLAND_REPLACER = markHTMLString(
	`async function replaceServerIsland(id, r) {
	let s = document.querySelector(\`script[data-island-id="\${id}"]\`);
	// If there's no matching script, or the request fails then return
	if (!s || !r || r.status !== 200 || r.headers.get('content-type')?.split(';')[0].trim() !== 'text/html') return;
	// Load the HTML before modifying the DOM in case of errors
	let html;
	try {
		html = await r.text();
	} catch {
		return;
	}
	// Remove the fallback content between the island's start marker and the island script.
	// The fallback can contain comments of its own (e.g. framework hydration markers), so look for the marker
	// itself, without walking past another island's script.
	let start = s.previousSibling;
	while (start && !(start.nodeType === 8 && start.data === '${SERVER_ISLAND_START}') && !(start.nodeType === 1 && start.hasAttribute('data-island-id'))) start = start.previousSibling;
	if (start && start.nodeType === 8) {
		while (s.previousSibling !== start) s.previousSibling.remove();
		start.remove();
	} else {
		// The marker is not a sibling (e.g. moved by the HTML parser): keep the previous behavior.
		while (s.previousSibling && s.previousSibling.nodeType !== 8 && s.previousSibling.data !== '${SERVER_ISLAND_START}')
			s.previousSibling.remove();
		s.previousSibling?.remove();
	}
	// Insert the new HTML
	s.before(document.createRange().createContextualFragment(html));
	// Remove the script. Prior to v5.4.2, this was the trick to force rerun of scripts.  Keeping it to minimize change to the existing behavior.
	s.remove();
}` // Very basic minification
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line && !line.startsWith('//'))
		.join(' '),
);
