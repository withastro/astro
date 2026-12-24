import { defineToolbarApp } from "astro/toolbar";

export default defineToolbarApp({
	async init(canvas, app, server) {
		if (new URLSearchParams(location.search).has('delay-init')) {
			await new Promise(resolve => window.addEventListener('finish-app-init', resolve, { once: true }));
		}
		const astroWindow = document.createElement('astro-dev-toolbar-window');
		const myButton = document.createElement('astro-dev-toolbar-button');
		myButton.size = 'medium';
		myButton.buttonStyle = 'purple';
		myButton.innerText = 'Click me!';

		myButton.addEventListener('click', () => {
			console.log('Clicked!');
		});

		app.toggleNotification({
			state: true,
			level: 'warning'
		})

		server.on("super-server-event", (data) => {
			astroWindow.appendChild(document.createTextNode(data.message));
		});

		astroWindow.appendChild(myButton);

		canvas.appendChild(astroWindow);
		if (location.search === '?confirm-close') {
			window.addEventListener('cancel-app-open', () => app.toggleState({ state: false }));
		}
		if (new URLSearchParams(location.search).has('open-on-init')) {
			app.toggleState({ state: true });
		}
	},
});
