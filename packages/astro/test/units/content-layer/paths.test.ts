import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	getAssetImportsFile,
	getDataStoreChunkSize,
	getModulesImportsFile,
} from '../../../dist/content/paths.js';
import { createMinimalSettings, createTempDir } from './test-helpers.ts';

describe('getDataStoreChunkSize', () => {
	it('uses the previous limit for the chunked shorthand', () => {
		const settings = createMinimalSettings(createTempDir(), {
			config: { experimental: { collectionStorage: 'chunked' } },
		});

		assert.equal(getDataStoreChunkSize(settings), 20 * 1024 * 1024);
	});

	it('uses the configured chunk size', () => {
		const settings = createMinimalSettings(createTempDir(), {
			config: {
				experimental: {
					collectionStorage: { type: 'chunked', chunkSize: 1024 },
				},
			},
		});

		assert.equal(getDataStoreChunkSize(settings), 1024);
	});
});

describe('import map paths', () => {
	it('returns separate dev and production filenames inside dotAstroDir', () => {
		const root = createTempDir();
		const settings = createMinimalSettings(root);

		assert.equal(
			getAssetImportsFile(settings, true).href,
			new URL('./dev-content-assets.mjs', settings.dotAstroDir).href,
		);
		assert.equal(
			getAssetImportsFile(settings, false).href,
			new URL('./content-assets.mjs', settings.dotAstroDir).href,
		);
		assert.equal(
			getModulesImportsFile(settings, true).href,
			new URL('./dev-content-modules.mjs', settings.dotAstroDir).href,
		);
		assert.equal(
			getModulesImportsFile(settings, false).href,
			new URL('./content-modules.mjs', settings.dotAstroDir).href,
		);
	});
});
