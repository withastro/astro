import { defineToolbarApp } from 'astro/toolbar';

export default defineToolbarApp({
	init(canvas, app) {
		if (new URLSearchParams(location.search).has('background-open')) {
			app.toggleState({ state: true });
			canvas.append('Requested open');
		}
	},
	beforeTogglingOff(canvas) {
		if (location.search === '?confirm-close') {
			const confirm = document.createElement('button');
			confirm.textContent = 'Allow close';
			canvas.append(confirm);
			return new Promise(resolve => {
				confirm.addEventListener('click', () => resolve(true), { once: true });
			});
		}
		return false;
	},
});
