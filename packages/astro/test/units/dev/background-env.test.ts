import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	devServerCommand,
	isBackgroundServerProcess,
	previewServerCommand,
} from '../../../dist/cli/server.js';

describe('isBackgroundServerProcess', () => {
	for (const config of [devServerCommand, previewServerCommand]) {
		const otherCommand = config.command === 'dev' ? 'preview' : 'dev';

		it(`returns true when ASTRO_BACKGROUND_SERVER is '${config.command}' (set by the background spawner)`, () => {
			assert.equal(
				isBackgroundServerProcess(config, {
					ASTRO_BACKGROUND_SERVER: config.command,
					[config.envVar]: '1',
				}),
				true,
			);
		});

		it(`returns false when ASTRO_BACKGROUND_SERVER is '${otherCommand}'`, () => {
			assert.equal(
				isBackgroundServerProcess(config, { ASTRO_BACKGROUND_SERVER: otherCommand }),
				false,
			);
		});

		it(`returns false when ${config.envVar} is '1' set by hand`, () => {
			assert.equal(isBackgroundServerProcess(config, { [config.envVar]: '1' }), false);
		});

		it(`returns false when ${config.envVar} is '0' (documented opt-out)`, () => {
			assert.equal(isBackgroundServerProcess(config, { [config.envVar]: '0' }), false);
		});

		it(`returns false when ${config.envVar} is unset`, () => {
			assert.equal(isBackgroundServerProcess(config, {}), false);
		});
	}
});
