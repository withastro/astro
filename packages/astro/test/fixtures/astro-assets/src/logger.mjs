import { createDebug } from 'obug';

export default function () {
	const debug = createDebug('astro-assets');
	debug.enabled = true;
	debug.log = console.debug;
	return { write: ({ message }) => debug(message) };
}
