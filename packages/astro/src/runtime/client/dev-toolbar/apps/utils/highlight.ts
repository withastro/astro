import type { DevToolbarHighlight } from '../../ui-library/highlight.js';
import type { Icon } from '../../ui-library/icons.js';

export function createHighlight(
	element: Element,
	icon?: Icon,
	additionalAttributes?: Record<string, string>,
) {
	const highlight = document.createElement('astro-dev-toolbar-highlight');
	if (icon) highlight.icon = icon;

	if (additionalAttributes) {
		for (const [key, value] of Object.entries(additionalAttributes)) {
			highlight.setAttribute(key, value);
		}
	}

	highlight.tabIndex = 0;
	if (isFixedInViewport(element)) highlight.style.position = 'fixed';

	positionHighlight(highlight, element);
	return highlight;
}

function isFixedInViewport(element: Element) {
	for (let current: Element | null = element; current; current = current.parentElement) {
		if (getComputedStyle(current).position === 'fixed') return true;
	}
	return false;
}

export function getHighlightRect(element: Element) {
	if (!element.getClientRects().length && getComputedStyle(element).display === 'contents') {
		const range = document.createRange();
		range.selectNodeContents(element);
		return range.getBoundingClientRect();
	}
	return element.getBoundingClientRect();
}

export function positionHighlight(highlight: DevToolbarHighlight, element: Element) {
	const rect = getHighlightRect(element);
	if (rect.width === 0 || rect.height === 0) {
		highlight.style.display = 'none';
		return;
	}
	highlight.style.display = 'block';
	// If the highlight is fixed, don't position based on scroll
	const fixed = highlight.style.position === 'fixed';
	// Make a highlight that is 10px bigger than the element on all sides
	highlight.style.top = `${Math.max(rect.top + (fixed ? 0 : window.scrollY) - 10, 0)}px`;
	highlight.style.left = `${Math.max(rect.left + (fixed ? 0 : window.scrollX) - 10, 0)}px`;
	highlight.style.width = `${rect.width + 15}px`;
	highlight.style.height = `${rect.height + 15}px`;
}

export function attachTooltipToHighlight(
	highlight: DevToolbarHighlight,
	tooltip: HTMLElement,
	originalElement: Element,
) {
	highlight.shadowRoot.append(tooltip);

	(['mouseover', 'focus'] as const).forEach((event) => {
		highlight.addEventListener(event, () => {
			tooltip.dataset.show = 'true';
			const originalRect = getHighlightRect(originalElement);
			const dialogRect = tooltip.getBoundingClientRect();

			// Prevent the tooltip from being off the screen
			if (originalRect.top < dialogRect.height) {
				// Not enough space above, show below
				tooltip.style.top = `${originalRect.height + 15}px`;
			} else {
				tooltip.style.top = `-${tooltip.offsetHeight}px`;
			}
			if (dialogRect.right > document.documentElement.clientWidth) {
				// Not enough space on the right, align to the right
				tooltip.style.right = '0px';
			} else if (dialogRect.left < 0) {
				// Not enough space on the left, align to the left
				tooltip.style.left = '0px';
			}
		});
	});

	(['mouseout', 'blur'] as const).forEach((event) => {
		highlight.addEventListener(event, () => {
			tooltip.dataset.show = 'false';
		});
	});
}
