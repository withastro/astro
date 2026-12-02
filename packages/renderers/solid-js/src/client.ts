import { createStore, onHydrationEnd, reconcile } from 'solid-js';
import { createComponent, hydrate, render } from '@solidjs/web';
import { slotName } from './slot-name.js';

const alreadyInitializedElements = new WeakMap<Element, any>();

// Solid 2 runs a single hydration pass per document: once a pass ends it sets
// `_$HY.done`, after which `hydrate()` falls back to a client render, and its
// hydration state (registry, `hydrating` flag) is global. Astro starts islands
// independently whenever their directive fires, so island starts run one at a
// time: each waits until the previous island's pass has ended (including the
// `setTimeout` Solid schedules to mark it done) and resets `_$HY.done` first.
// Starts that don't hydrate (`client:only`, or unmounted before their turn) start
// no pass, so the next island can start right away.
// See https://github.com/withastro/astro/issues/18920.
let islandQueue: Promise<void> = Promise.resolve();

/** `start` returns whether it began a hydration pass. */
function queueIslandStart(start: () => boolean): Promise<void> {
	const run = islandQueue.then(
		() =>
			new Promise<void>((resolve) => {
				if (start()) onHydrationEnd(() => queueMicrotask(() => setTimeout(resolve)));
				else resolve();
			}),
	);
	islandQueue = run.catch(() => {});
	return run;
}

export default (element: HTMLElement) =>
	(Component: any, props: any, slotted: any, { client }: { client: string }) => {
		if (!element.hasAttribute('ssr')) return;
		const isHydrate = client !== 'only';

		let slot: HTMLElement | null;
		let _slots: Record<string, any> = {};
		if (Object.keys(slotted).length > 0) {
			// hydratable
			if (client !== 'only') {
				const iterator = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT, (node) => {
					if (node === element) return NodeFilter.FILTER_SKIP;
					if (node.nodeName === 'ASTRO-SLOT') return NodeFilter.FILTER_ACCEPT;
					if (node.nodeName === 'ASTRO-ISLAND') return NodeFilter.FILTER_REJECT;
					return NodeFilter.FILTER_SKIP;
				});
				while ((slot = iterator.nextNode() as HTMLElement | null))
					_slots[slot.getAttribute('name') || 'default'] = slot;
			}
			for (const [rawKey, value] of Object.entries(slotted)) {
				const key = slotName(rawKey);
				if (_slots[key]) continue;
				_slots[key] = document.createElement('astro-slot');
				if (key !== 'default') _slots[key].setAttribute('name', key);
				_slots[key].innerHTML = value;
			}
		}

		const { default: children, ...slots } = _slots;
		const renderId = element.dataset.solidRenderId;
		if (alreadyInitializedElements.has(element)) {
			// update the mounted component
			alreadyInitializedElements.get(element)!(
				// reconcile will make sure to apply as little updates as possible, and also remove missing values w/o breaking reactivity
				reconcile({
					...props,
					...slots,
					children,
				}),
			);
		} else {
			const [store, setStore] = createStore({
				...props,
				...slots,
				children,
			});
			// store the function to update the current mounted component
			alreadyInitializedElements.set(element, setStore);

			// No boundary wrapper: the server render ships fully-settled HTML with
			// no boundary of its own, and hydration structure must match. Async is
			// first-class in Solid 2.0; components that want a fallback bring
			// their own Loading boundary (present in both renders).
			const fn = () => createComponent(Component, store);

			let dispose: (() => void) | undefined;
			let unmounted = false;
			element.addEventListener(
				'astro:unmount',
				() => {
					unmounted = true;
					dispose?.();
				},
				{ once: true },
			);
			return queueIslandStart(() => {
				if (unmounted) return false;
				if (isHydrate) {
					const hy = (globalThis as any)._$HY;
					if (hy) hy.done = false;
					dispose = hydrate(fn, element, { renderId });
					return true;
				}
				// For client:only, clear the fallback content before rendering.
				// Solid's render() appends rather than replaces when existing children are present.
				element.innerHTML = '';
				dispose = render(fn, element);
				return false;
			});
		}
	};
