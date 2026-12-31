import { renderToString } from '@astrojs/runtime';
import Page from './components/Page.astro';
import Plain from './components/Plain.astro';
import Slotted from './components/Slotted.astro';

export function render() {
	return renderToString(Page);
}

export function renderPlain() {
	return renderToString(Plain);
}

export function renderSlotted() {
	return renderToString(Slotted);
}

export { default as renderer } from '@astrojs/vue-renderer/server.js';
export { default as Counter } from './components/Counter.vue';
export { default as Greeting } from './components/Greeting.vue';
