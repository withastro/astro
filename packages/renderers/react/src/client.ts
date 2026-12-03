import { createElement, startTransition } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import StaticHtml from './static-html.js';

function isAlreadyHydrated(element: HTMLElement) {
	for (const key in element) {
		if (key.startsWith('__reactContainer')) {
			return key as keyof HTMLElement;
		}
	}
}

const reactPropsMap: Record<string, string> = {
	class: 'className',
	for: 'htmlFor',
};

let clientIds = 0;

function createReactElementFromDOMElement(element: any, id?: number, key?: number): any {
	if (id === undefined) {
		clientIds += 1;
		id = clientIds;
		key = 0;
	}

	let attrs: Record<string, string> = {};
	for (const attr of element.attributes) {
		const propName = reactPropsMap[attr.name] || attr.name;
		attrs[propName] = attr.value;
	}

	attrs.key = `${id}-${key}`;

	if (element.firstChild === null) {
		return createElement(element.localName, attrs);
	}

	let childKey = 0;
	return createElement(
		element.localName,
		attrs,
		Array.from(element.childNodes)
			.map((c: any) => {
				if (c.nodeType === Node.TEXT_NODE) {
					// Match the server: whitespace-only text is dropped, except a
					// no-break space, which is content.
					// See: https://github.com/withastro/astro/issues/18934
					if (!c.data.includes(' ') && !/\S/.test(c.data)) {
						return undefined;
					}
					return c.data;
				} else if (c.nodeType === Node.ELEMENT_NODE) {
					childKey += 1;
					return createReactElementFromDOMElement(c, id, childKey);
				} else {
					return undefined;
				}
			})
			.filter((a) => !!a),
	);
}

function getChildren(childString: string, experimentalReactChildren: boolean) {
	if (experimentalReactChildren && childString) {
		let children = [];
		let template = document.createElement('template');
		template.innerHTML = childString;
		// Include top-level text nodes: the server keeps them, so dropping them
		// here caused hydration mismatches. Same keep rule as above.
		// See: https://github.com/withastro/astro/issues/18934
		for (let child of template.content.childNodes) {
			if (child.nodeType === Node.TEXT_NODE) {
				if (!child.data.includes(' ') && !/\S/.test(child.data)) {
					continue;
				}
				children.push(child.data);
			} else if (child.nodeType === Node.ELEMENT_NODE) {
				children.push(createReactElementFromDOMElement(child));
			}
		}
		return children;
	} else if (childString) {
		return createElement(StaticHtml, { value: childString });
	} else {
		return undefined;
	}
}

// Keep a map of roots so we can reuse them on re-renders
let rootMap = new WeakMap<HTMLElement, Root>();
const getOrCreateRoot = (element: HTMLElement, creator: () => Root) => {
	let root = rootMap.get(element);
	if (!root) {
		root = creator();
		rootMap.set(element, root);
	}
	return root;
};

export default (element: HTMLElement) =>
	(
		Component: any,
		props: Record<string, any>,
		{ default: children, ...slotted }: Record<string, any>,
		{ client }: Record<string, string>,
	) => {
		if (!element.hasAttribute('ssr')) return;

		const actionKey = element.getAttribute('data-action-key');
		const actionName = element.getAttribute('data-action-name');
		const stringifiedActionResult = element.getAttribute('data-action-result');

		const formState =
			actionKey && actionName && stringifiedActionResult
				? [JSON.parse(stringifiedActionResult), actionKey, actionName]
				: undefined;

		const renderOptions = {
			identifierPrefix: element.getAttribute('prefix'),
			formState,
		};
		for (const [key, value] of Object.entries(slotted)) {
			props[key] = createElement(StaticHtml, { value, name: key });
		}

		const componentEl = createElement(
			Component,
			props,
			getChildren(children, element.hasAttribute('data-react-children')),
		);
		const rootKey = isAlreadyHydrated(element);
		// HACK: delete internal react marker for nested components to suppress aggressive warnings
		if (rootKey) {
			delete element[rootKey];
		}
		if (client === 'only') {
			return startTransition(() => {
				const root = getOrCreateRoot(element, () => {
					const r = createRoot(element);
					element.addEventListener('astro:unmount', () => r.unmount(), { once: true });
					return r;
				});
				root.render(componentEl);
			});
		}
		startTransition(() => {
			const root = getOrCreateRoot(element, () => {
				const r = hydrateRoot(element, componentEl, renderOptions as any);
				element.addEventListener('astro:unmount', () => r.unmount(), { once: true });
				return r;
			});
			root.render(componentEl);
		});
	};
