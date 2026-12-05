import { encodeHexLowerCase } from '@oslojs/encoding';
import { encryptString, generateCspDigest } from '../../core/encryption.js';
import type { SSRResult } from '../../../types.js';
import { markHTMLString, stringifyForScript } from '../escape.js';
import { renderChild } from './any.js';
import { createThinHead, type ThinHead } from './astro/head-and-content.js';
import { chunkToString, type RenderDestination } from './common.js';
import { createRenderInstruction } from './instruction.js';
import { SERVER_ISLAND_START } from './server-islands-shared.js';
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

// How many islands on each page have used each request digest, to keep host ids unique per page.
const hostIdDigestCounts = new WeakMap<SSRResult, Map<string, number>>();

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
	private islandContentPromise: Promise<string> | undefined;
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
		const islandContent = await this.getIslandContent();
		const hostId = this.hostId;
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

	/**
	 * Builds the inline script that fetches the island and sets `hostId` to match it. Runs once;
	 * concurrent and later calls share the first result.
	 */
	getIslandContent(): Promise<string> {
		this.islandContentPromise ??= this.computeIslandContent();
		return this.islandContentPromise;
	}

	private async computeIslandContent(): Promise<string> {
		const componentPath = this.getComponentPath();
		const componentExport = this.getComponentExport();
		const serverIslandNameMap = await this.result.getServerIslandNameMap();
		let componentId = serverIslandNameMap.get(componentPath);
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
		const encryptOptions = { deterministic: this.result.prerender };

		// Encrypt componentExport
		const componentExportEncrypted = await encryptString(
			key,
			componentExport,
			`export:${componentId}`,
			encryptOptions,
		);

		const propsEncrypted =
			Object.keys(this.props).length === 0
				? ''
				: await encryptString(
						key,
						JSON.stringify(this.props),
						`props:${componentId}`,
						encryptOptions,
					);

		// Encrypt slots
		const slotsEncrypted =
			Object.keys(renderedSlots).length === 0
				? ''
				: await encryptString(
						key,
						JSON.stringify(renderedSlots),
						`slots:${componentId}`,
						encryptOptions,
					);

		const slash = this.result.base.endsWith('/') ? '' : '/';
		let serverIslandUrl = `${this.result.base}${slash}_server-islands/${componentId}${this.result.trailingSlash === 'always' ? '/' : ''}`;

		// Determine if its safe to use a GET request
		const potentialSearchParams = createSearchParams(
			componentExportEncrypted,
			propsEncrypted,
			slotsEncrypted,
		);
		const useGETRequest = isWithinURLLimit(serverIslandUrl, potentialSearchParams);

		if (useGETRequest) {
			serverIslandUrl += '?' + potentialSearchParams.toString();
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

		// Derived from the request, which holds the encrypted island data, so that prerendered pages
		// get the same id on every build. The count tells apart identical islands on one page:
		// `replaceServerIsland` fills the first script with a matching id, so a shared id would let
		// one island's response fill another.
		const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(method));
		const requestDigest = encodeHexLowerCase(new Uint8Array(digest)).slice(0, 32);
		let digestCounts = hostIdDigestCounts.get(this.result);
		if (!digestCounts) {
			digestCounts = new Map();
			hostIdDigestCounts.set(this.result, digestCounts);
		}
		const index = digestCounts.get(requestDigest) ?? 0;
		digestCounts.set(requestDigest, index + 1);
		const hostId = `${requestDigest}-${index}`;
		this.hostId = hostId;

		// Identical islands fetch the same URL, so only the first one preloads it.
		if (useGETRequest && index === 0) {
			this.result._metadata.extraHead.push(
				markHTMLString(
					`<link rel="preload" as="fetch" href="${toAttributeString(serverIslandUrl)}" crossorigin="anonymous">`,
				),
			);
		}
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
	// Remove any placeholder content before the island script
	while (s.previousSibling && s.previousSibling.nodeType !== 8 && s.previousSibling.data !== '${SERVER_ISLAND_START}')
		s.previousSibling.remove();
	s.previousSibling?.remove();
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
