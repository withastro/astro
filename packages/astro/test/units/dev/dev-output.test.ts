import * as assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { formatStopOutput } from '../../../dist/cli/dev/stop.js';
import { formatStatusOutput } from '../../../dist/cli/dev/status.js';
import {
	formatBackgroundOutput,
	formatServerRunningMessage,
} from '../../../dist/cli/dev/background.js';
import {
	buildBackgroundArgs,
	formatServerRunningMessage as formatGenericServerRunningMessage,
	previewServerCommand,
} from '../../../dist/cli/server.js';
import { getLogFileURL } from '../../../dist/core/dev/lockfile.js';

// #region formatStopOutput
describe('formatStopOutput', () => {
	it('formats a successful stop', () => {
		const result = JSON.parse(formatStopOutput({ stopped: true, pid: 12345 }));
		assert.equal(result.stopped, true);
		assert.equal(result.pid, 12345);
	});

	it('formats a not-running stop', () => {
		const result = JSON.parse(formatStopOutput({ stopped: false, reason: 'not_running' }));
		assert.equal(result.stopped, false);
		assert.equal(result.reason, 'not_running');
	});

	it('produces valid JSON', () => {
		const output = formatStopOutput({ stopped: true, pid: 1 });
		assert.doesNotThrow(() => JSON.parse(output));
	});
});
// #endregion

// #region formatStatusOutput
describe('formatStatusOutput', () => {
	it('formats a running server', () => {
		const result = JSON.parse(
			formatStatusOutput({
				running: true,
				pid: 12345,
				url: 'http://localhost:4321',
				port: 4321,
				background: false,
				uptime: 3600,
			}),
		);
		assert.equal(result.running, true);
		assert.equal(result.pid, 12345);
		assert.equal(result.url, 'http://localhost:4321');
		assert.equal(result.port, 4321);
		assert.equal(result.uptime, 3600);
	});

	it('formats a not-running server', () => {
		const result = JSON.parse(formatStatusOutput({ running: false }));
		assert.equal(result.running, false);
		assert.equal(result.pid, undefined);
	});

	it('produces valid JSON', () => {
		const output = formatStatusOutput({ running: false });
		assert.doesNotThrow(() => JSON.parse(output));
	});
});
// #endregion

// #region formatBackgroundOutput
describe('formatBackgroundOutput', () => {
	it('formats a successful background start', () => {
		const result = JSON.parse(
			formatBackgroundOutput({
				pid: 12345,
				url: 'http://localhost:4321',
			}),
		);
		assert.equal(result.pid, 12345);
		assert.equal(result.url, 'http://localhost:4321');
	});

	it('formats an existing server response', () => {
		const result = JSON.parse(
			formatBackgroundOutput({
				pid: 12345,
				url: 'http://localhost:4321',
				existing: true,
			}),
		);
		assert.equal(result.existing, true);
	});

	it('formats an error response', () => {
		const result = JSON.parse(
			formatBackgroundOutput({
				error: 'timeout',
				message: 'Dev server failed to start within 30s.',
			}),
		);
		assert.equal(result.error, 'timeout');
		assert.equal(result.message, 'Dev server failed to start within 30s.');
	});

	it('produces valid JSON', () => {
		const output = formatBackgroundOutput({ pid: 1, url: 'http://localhost:4321' });
		assert.doesNotThrow(() => JSON.parse(output));
	});
});
// #endregion

// #region formatServerRunningMessage
describe('formatServerRunningMessage', () => {
	const base = {
		pid: 54576,
		port: 4321,
		url: 'http://localhost:4321',
		background: true,
		startedAt: '2026-05-05T10:00:00.000Z',
	};

	it('omits the Network section when there are no network urls', () => {
		const output = formatServerRunningMessage(base);
		assert.equal(
			output,
			'Dev server running at http://localhost:4321 (pid 54576)\n' +
				'  Stop:   astro dev stop\n' +
				'  Status: astro dev status\n' +
				'  Logs:   astro dev logs',
		);
	});

	it('omits the Network section when network is an empty array', () => {
		const output = formatServerRunningMessage({
			...base,
			urls: { local: ['http://localhost:4321/'], network: [] },
		});
		assert.ok(!output.includes('Network'));
	});

	it('lists every network address when --host exposed them', () => {
		const output = formatServerRunningMessage({
			...base,
			urls: {
				local: ['http://localhost:4321/'],
				network: ['http://192.168.1.30:4321/', 'http://100.96.45.51:4321/'],
			},
		});
		assert.equal(
			output,
			'Dev server running at http://localhost:4321 (pid 54576)\n' +
				'  Network:\n' +
				'    http://192.168.1.30:4321/\n' +
				'    http://100.96.45.51:4321/\n' +
				'  Stop:   astro dev stop\n' +
				'  Status: astro dev status\n' +
				'  Logs:   astro dev logs',
		);
	});

	it('uses "already running" wording for an existing server', () => {
		const output = formatServerRunningMessage(base, { existing: true });
		assert.ok(output.startsWith('Dev server already running at http://localhost:4321 (pid 54576)'));
	});
});
// #endregion

// #region shared server utilities
describe('shared server utilities', () => {
	const base = {
		pid: 54576,
		port: 4321,
		url: 'http://localhost:4321',
		background: true,
		startedAt: '2026-05-05T10:00:00.000Z',
	};

	it('formats preview server management commands', () => {
		const output = formatGenericServerRunningMessage(base, previewServerCommand);
		assert.equal(
			output,
			'Preview server running at http://localhost:4321 (pid 54576)\n' +
				'  Stop:   astro preview stop\n' +
				'  Status: astro preview status\n' +
				'  Logs:   astro preview logs',
		);
	});

	it('builds preview child process args without --background', () => {
		assert.deepEqual(
			buildBackgroundArgs('preview', {
				_: [],
				port: 3000,
				host: true,
				config: 'astro.config.mjs',
				root: '.',
				allowedHosts: 'example.com',
				json: true,
			}),
			[
				'preview',
				'--port',
				'3000',
				'--host',
				'--config',
				'astro.config.mjs',
				'--root',
				path.resolve('.'),
				'--allowed-hosts',
				'example.com',
				'--json',
			],
		);
	});

	it('forwards a relative --root as an absolute path', () => {
		assert.deepEqual(buildBackgroundArgs('dev', { _: [], root: 'app' }), [
			'dev',
			'--root',
			path.resolve('app'),
		]);
	});

	it('forwards --mode, --site, --base, --out-dir, --verbose, --silent, and --open', () => {
		assert.deepEqual(
			buildBackgroundArgs('dev', {
				_: [],
				mode: 'staging',
				site: 'https://example.com',
				base: '/app',
				outDir: 'build',
				verbose: true,
				silent: false,
				open: '/dashboard',
			}),
			[
				'dev',
				'--mode',
				'staging',
				'--site',
				'https://example.com',
				'--base',
				'/app',
				'--out-dir',
				'build',
				'--verbose',
				'--open',
				'/dashboard',
			],
		);
	});

	it('forwards boolean --open without a value', () => {
		assert.deepEqual(buildBackgroundArgs('dev', { _: [], open: true }), ['dev', '--open']);
	});

	it('does not forward --open when false', () => {
		assert.deepEqual(buildBackgroundArgs('dev', { _: [], open: false }), ['dev']);
	});

	it('forwards --silent', () => {
		assert.deepEqual(buildBackgroundArgs('dev', { _: [], silent: true }), ['dev', '--silent']);
	});

	it('forwards --force so the background server clears the content layer cache', () => {
		assert.deepEqual(buildBackgroundArgs('dev', { _: [], force: true }), ['dev', '--force']);
	});

	it('uses separate dev and preview log files', () => {
		const root = new URL('file:///project/');
		assert.equal(getLogFileURL(root).href, 'file:///project/.astro/dev.log');
		assert.equal(getLogFileURL(root, 'preview').href, 'file:///project/.astro/preview.log');
	});
});
// #endregion
