import type { ResolvedDevToolbarApp } from '../../../../../types/public/toolbar.js';
import { settings } from '../../settings.js';
import type { DevToolbarHighlight } from '../../ui-library/highlight.js';
import { getHighlightRect, positionHighlight } from '../utils/highlight.js';
import { closeOnOutsideClick } from '../utils/window.js';
import { processAnnotations } from './annotations.js';
import {
	type AuditRule,
	type ResolvedAuditRule,
	resolveAuditRule,
	rulesCategories,
} from './rules/index.js';
import { DevToolbarAuditListItem } from './ui/audit-list-item.js';
import { DevToolbarAuditListWindow } from './ui/audit-list-window.js';
import { createAuditUI } from './ui/audit-ui.js';

const icon =
	'<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 1 20 16" aria-hidden="true"><path fill="#fff" d="M.6 2A1.1 1.1 0 0 1 1.7.9h16.6a1.1 1.1 0 1 1 0 2.2H1.6A1.1 1.1 0 0 1 .8 2Zm1.1 7.1h6a1.1 1.1 0 0 0 0-2.2h-6a1.1 1.1 0 0 0 0 2.2ZM9.3 13H1.8a1.1 1.1 0 1 0 0 2.2h7.5a1.1 1.1 0 1 0 0-2.2Zm11.3 1.9a1.1 1.1 0 0 1-1.5 0l-1.7-1.7a4.1 4.1 0 1 1 1.6-1.6l1.6 1.7a1.1 1.1 0 0 1 0 1.6Zm-5.3-3.4a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.8Z"/></svg>';

export type Audit = {
	auditedElement: HTMLElement;
	rule: ResolvedAuditRule;
	card: HTMLElement | null;
};

try {
	customElements.define('astro-dev-toolbar-audit-window', DevToolbarAuditListWindow);
	customElements.define('astro-dev-toolbar-audit-list-item', DevToolbarAuditListItem);
} catch {}

let showState = false;

export default {
	id: 'astro:audit',
	name: 'Audit',
	icon: icon,
	async init(canvas, eventTarget) {
		let audits: Audit[] = [];
		const highlights = new Map<HTMLElement, DevToolbarHighlight>();
		let auditWindow = document.createElement(
			'astro-dev-toolbar-audit-window',
		) as DevToolbarAuditListWindow;
		let hasCreatedUI = false;
		let lintVersion = 0;
		auditWindow.popover = '';

		canvas.appendChild(auditWindow);

		let mutationDebounce: ReturnType<typeof setTimeout>;
		const observer = new MutationObserver(() => {
			// We don't want to rerun the audit lints on every single mutation, so we'll debounce it.
			if (mutationDebounce) {
				clearTimeout(mutationDebounce);
			}

			mutationDebounce = setTimeout(() => {
				settings.logger.verboseLog('Rerunning audit lints because the DOM has been updated.');

				// Even though we're ready to run the lints, we'll wait for the next idle period to do so, as it is less likely
				// to interfere with any other work the browser is doing post-mutation. For instance, the page or the user might
				// be interacting with the newly added elements, or the browser might be doing some work (layout, paint, etc.)
				if ('requestIdleCallback' in window) {
					window.requestIdleCallback(run, { timeout: 300 });
				} else {
					// Fallback for old versions of Safari, we'll assume that things are less likely to be busy after 150ms.
					setTimeout(run, 150);
				}
			}, 250);
		});

		setupObserver();

		document.addEventListener('astro:before-preparation', () => {
			observer.disconnect();
		});
		document.addEventListener('astro:after-swap', async () => {
			setupObserver(false);
			run();
		});
		document.addEventListener('astro:page-load', async () => {
			refreshLintPositions();

			// HACK: View transitions add a route announcer after this event, so we need to wait for it to be added
			setTimeout(() => {
				setupObserver();
			}, 100);
		});

		eventTarget.addEventListener('app-toggled', (event: any) => {
			if (event.detail.state === true) {
				showState = true;
				createAuditsUI();
			} else {
				showState = false;
			}
		});

		closeOnOutsideClick(eventTarget, () => {
			const activeAudits = audits.filter((audit) => audit.card?.hasAttribute('active'));

			if (activeAudits.length > 0) {
				activeAudits.forEach((audit) => {
					audit.card?.toggleAttribute('active', false);
				});
				return true;
			}

			return false;
		});

		function createAuditsUI() {
			if (hasCreatedUI) return;

			const fragment = document.createDocumentFragment();
			const byElement = new Map<HTMLElement, Audit[]>();
			for (const audit of audits) {
				const group = byElement.get(audit.auditedElement);
				if (group) group.push(audit);
				else byElement.set(audit.auditedElement, [audit]);
			}
			for (const [element, group] of byElement) {
				const highlight = createAuditUI(element, group, audits);
				highlights.set(element, highlight);
				fragment.appendChild(highlight);
			}

			auditWindow.audits = audits;
			canvas.appendChild(fragment);

			hasCreatedUI = true;
		}

		async function run() {
			processAnnotations();
			await lint();
		}

		async function lint() {
			const version = ++lintVersion;
			const findings: Audit[] = [];
			const selectorCache = new Map<string, NodeListOf<Element>>();
			for (const ruleCategory of rulesCategories) {
				for (const rule of ruleCategory.rules) {
					const elements =
						selectorCache.get(rule.selector) ?? document.querySelectorAll(rule.selector);
					let matches: Element[] = [];
					if (typeof rule.match === 'undefined') {
						matches = Array.from(elements);
					} else {
						for (const element of elements) {
							try {
								if (await rule.match(element)) {
									matches.push(element);
								}
							} catch (e) {
								settings.logger.error(`Error while running audit's match function: ${e}`);
							}
						}
					}
					for (const element of matches) {
						await createAuditProblem(rule, element, findings);
					}
				}
			}

			if (version !== lintVersion) return;
			for (const highlight of highlights.values()) highlight.remove();
			highlights.clear();
			audits = findings;
			hasCreatedUI = false;
			if (showState) createAuditsUI();

			eventTarget.dispatchEvent(
				new CustomEvent('toggle-notification', {
					detail: {
						state: audits.length > 0,
					},
				}),
			);
		}

		async function createAuditProblem(
			rule: AuditRule,
			originalElement: Element,
			findings: Audit[],
		) {
			const computedStyle = window.getComputedStyle(originalElement);
			const targetedElement = (originalElement.children[0] as HTMLElement) || originalElement;

			// If the element is hidden, don't do anything
			if (computedStyle.display === 'contents') {
				const { width, height } = getHighlightRect(originalElement);
				if (!width || !height) return;
			} else if (targetedElement.offsetParent === null || computedStyle.display === 'none') {
				return;
			}

			// If the element is an image that hasn't loaded yet, wait for it so that
			// position-based checks (e.g. above/below the fold) have accurate layout data.
			if (originalElement.nodeName === 'IMG' && !(originalElement as HTMLImageElement).complete) {
				await new Promise<void>((resolve) => {
					originalElement.addEventListener('load', () => resolve(), { once: true });
					originalElement.addEventListener('error', () => resolve(), { once: true });
				});
			}

			findings.push({
				auditedElement: originalElement as HTMLElement,
				rule: resolveAuditRule(rule, originalElement),
				card: null,
			});
		}

		function refreshLintPositions() {
			highlights.forEach((highlight, element) => {
				positionHighlight(highlight, element);
			});
		}

		(['scroll', 'resize'] as const).forEach((event) => {
			window.addEventListener(event, refreshLintPositions);
		});

		await run();

		function setupObserver(childList = true) {
			observer.observe(document.body, {
				attributeFilter: ['client-render-time', 'server-render-time'],
				childList,
				subtree: true,
			});
		}
	},
} satisfies ResolvedDevToolbarApp;
