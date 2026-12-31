import type { ExternalImageService } from 'astro';
import { baseService } from 'astro/assets';

const service: ExternalImageService = {
	validateOptions: baseService.validateOptions,
	getHTMLAttributes: baseService.getHTMLAttributes,
	getURL: ({ src }) => `${src}?optimized`,
	// Answers without fetching the image, so the build needs no network.
	getRemoteSize: async () => ({ width: 300, height: 200, format: 'png' }),
};

export default service;
