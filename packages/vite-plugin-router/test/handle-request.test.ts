import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getEnvironment, setEnvironment } from '../dist/internal/core/environment/index.js';
import { productionEnvironment } from '../dist/internal/core/environment/production.js';
import { createLoader } from '../dist/internal/core/module-loader/index.js';
import { SERIALIZED_MANIFEST_ID } from '../dist/internal/core/constants.js';
import { loadFetchHandler } from '../dist/vite-plugin-app/handle-request.js';

const ENVIRONMENT_MODULE_URL = new URL('../dist/internal/core/environment/index.js', import.meta.url)
	.href;
const LOGGER_MODULE_URL = new URL('../dist/internal/core/logger/manifest-logger.js', import.meta.url)
	.href;
// Only compared by identity.
const defaultLogger = {} as any;

describe('loadFetchHandler', () => {
	it('registers the runner manifest in the registries the module runner currently serves', async () => {
		const appManifest = {} as any;
		const runnerManifest = {} as any;
		const devEnvironment = { ...productionEnvironment, name: 'dev-test' };
		setEnvironment(appManifest, devEnvironment);

		// Stand-ins for the registry modules after a runner full reload
		// re-evaluated them into fresh instances.
		const runnerEnvironments = new Map();
		const runnerLoggers = new Map();
		const loader = createLoader({
			async import(id: string) {
				if (id === SERIALIZED_MANIFEST_ID) return { manifest: runnerManifest };
				if (id === ENVIRONMENT_MODULE_URL) {
					return { setEnvironment: (m: unknown, env: unknown) => runnerEnvironments.set(m, env) };
				}
				if (id === LOGGER_MODULE_URL) {
					return { setLogger: (m: unknown, logger: unknown) => runnerLoggers.set(m, logger) };
				}
				throw new Error(`Unexpected import: ${id}`);
			},
		});
		const app = { manifest: appManifest, logger: defaultLogger, setFetchHandler() {} } as any;

		await loadFetchHandler(app, loader);

		assert.equal(runnerEnvironments.get(runnerManifest), devEnvironment);
		assert.equal(runnerLoggers.get(runnerManifest), defaultLogger);
		// The statically imported registry is not where the fetchable graph reads.
		assert.equal(getEnvironment(runnerManifest), productionEnvironment);
	});
});
