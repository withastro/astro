import { renderToString } from '@astrojs/runtime';
import Page from './components/Many.astro';

export function render() {
	return renderToString(Page);
}
