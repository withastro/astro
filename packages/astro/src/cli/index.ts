import { MriCliArgumentParser } from './infra/mri-cli-argument-parser.js';
import type { Flags } from './flags.js';

type CLICommand =
	| 'help'
	| 'version'
	| 'add'
	| 'create-key'
	| 'docs'
	| 'dev'
	| 'build'
	| 'preview'
	| 'sync'
	| 'check'
	| 'info'
	| 'preferences'
	| 'telemetry';

/** Determine which command the user requested */
function resolveCommand(flags: Flags): CLICommand {
	const cmd = flags._[2] as string;
	if (flags.version) return 'version';

	const supportedCommands = new Set([
		'add',
		'sync',
		'telemetry',
		'preferences',
		'dev',
		'build',
		'preview',
		'check',
		'create-key',
		'docs',
		'info',
	]);
	if (supportedCommands.has(cmd)) {
		return cmd as CLICommand;
	}
	return 'help';
}

/**
 * Run the given command with the given flags.
 * NOTE: This function provides no error handling, so be sure
 * to present user-friendly error output where the fn is called.
 **/
async function runCommand(cmd: string, flags: Flags) {
	const [
		{ createLoggerFromFlags },
		{ piccoloreTextStyler: textStyler },
		{ BuildTimeAstroVersionProvider },
		{ LoggerHelpDisplay },
		{ CliCommandRunner },
	] = await Promise.all([
		import('./flags.js'),
		import('./infra/piccolore-text-styler.js'),
		import('./infra/build-time-astro-version-provider.js'),
		import('./infra/logger-help-display.js'),
		import('./infra/cli-command-runner.js'),
	]);
	const logger = createLoggerFromFlags(flags);
	const astroVersionProvider = new BuildTimeAstroVersionProvider();
	const helpDisplay = new LoggerHelpDisplay({
		logger,
		flags,
		textStyler,
		astroVersionProvider,
	});
	const runner = new CliCommandRunner({ helpDisplay });

	// These commands can run directly without parsing the user config.
	switch (cmd) {
		/** Display --help flag */
		case 'help': {
			const { DEFAULT_HELP_PAYLOAD } = await import('./help/index.js');
			helpDisplay.show(DEFAULT_HELP_PAYLOAD);
			return;
		}
		/** Display --version flag */
		case 'version': {
			const { formatVersion } = await import('./utils/format-version.js');
			logger.info(
				'SKIP_FORMAT',
				formatVersion({ name: 'astro', textStyler, astroVersionProvider }),
			);
			return;
		}
		case 'info': {
			const [
				{ ProcessOperatingSystemProvider },
				{ CliAstroConfigResolver },
				{ ProcessPackageManagerUserAgentProvider },
				{ ProcessNodeVersionProvider },
				{ CliDebugInfoProvider },
				{ TinyexecCommandExecutor },
				{ getPackageManager },
				{ StyledDebugInfoFormatter },
				{ ClackPrompt },
				{ TinyclipClipboard },
				{ PassthroughTextStyler },
				{ infoCommand },
			] = await Promise.all([
				import('./infra/process-operating-system-provider.js'),
				import('./info/infra/cli-astro-config-resolver.js'),
				import('./info/infra/process-package-manager-user-agent-provider.js'),
				import('./info/infra/process-node-version-provider.js'),
				import('./info/infra/cli-debug-info-provider.js'),
				import('./infra/tinyexec-command-executor.js'),
				import('./info/core/get-package-manager.js'),
				import('./info/infra/styled-debug-info-formatter.js'),
				import('./info/infra/clack-prompt.js'),
				import('./info/infra/tinyclip-clipboard.js'),
				import('./infra/passthrough-text-styler.js'),
				import('./info/core/info.js'),
			]);
			const operatingSystemProvider = new ProcessOperatingSystemProvider();
			const astroConfigResolver = new CliAstroConfigResolver({ flags });
			const commandExecutor = new TinyexecCommandExecutor();
			const packageManagerUserAgentProvider = new ProcessPackageManagerUserAgentProvider();
			const nodeVersionProvider = new ProcessNodeVersionProvider();
			const debugInfoProvider = new CliDebugInfoProvider({
				config: await astroConfigResolver.resolve(),
				astroVersionProvider,
				operatingSystemProvider,
				packageManager: await getPackageManager({
					packageManagerUserAgentProvider,
					commandExecutor,
				}),
				nodeVersionProvider,
			});
			const prompt = new ClackPrompt({ force: flags.copy });
			const clipboard = new TinyclipClipboard({
				logger,
				prompt,
			});

			return await runner.run(infoCommand, {
				logger,
				debugInfoProvider,
				getDebugInfoFormatter: ({ pretty }) =>
					new StyledDebugInfoFormatter({
						textStyler: pretty ? textStyler : new PassthroughTextStyler(),
					}),
				clipboard,
			});
		}
		case 'create-key': {
			const [{ CryptoKeyGenerator }, { createKeyCommand }] = await Promise.all([
				import('./create-key/infra/crypto-key-generator.js'),
				import('./create-key/core/create-key.js'),
			]);

			const keyGenerator = new CryptoKeyGenerator();
			return await runner.run(createKeyCommand, { logger, keyGenerator });
		}
		case 'docs': {
			const [
				{ TinyexecCommandExecutor },
				{ ProcessOperatingSystemProvider },
				{ ProcessCloudIdeProvider },
				{ openDocsCommand },
			] = await Promise.all([
				import('./infra/tinyexec-command-executor.js'),
				import('./infra/process-operating-system-provider.js'),
				import('./docs/infra/process-cloud-ide-provider.js'),
				import('./docs/core/open-docs.js'),
			]);
			const commandExecutor = new TinyexecCommandExecutor();
			const operatingSystemProvider = new ProcessOperatingSystemProvider();
			const cloudIdeProvider = new ProcessCloudIdeProvider();

			return await runner.run(openDocsCommand, {
				url: 'https://docs.astro.build/',
				logger,
				commandExecutor,
				operatingSystemProvider,
				cloudIdeProvider,
			});
		}
		case 'telemetry': {
			// Do not track session start, since the user may be trying to enable,
			// disable, or modify telemetry settings.
			const { update } = await import('./telemetry/index.js');
			const subcommand = flags._[3]?.toString();
			await update(subcommand, { flags });
			return;
		}
		case 'sync': {
			const { sync } = await import('./sync/index.js');
			await sync({ flags });
			return;
		}
		case 'preferences': {
			const { preferences } = await import('./preferences/index.js');
			const [subcommand, key, value] = flags._.slice(3).map((v) => v.toString());
			const exitCode = await preferences(subcommand, key, value, { flags });
			return process.exit(exitCode);
		}
	}

	if (flags.verbose) {
		// In verbose/debug mode, we log the debug logs asap before any potential errors could appear
		const { enableVerboseLogging } = await import('../core/logger/node.js');
		enableVerboseLogging();
	}

	if (cmd !== 'check') {
		const { notify } = await import('./telemetry/index.js');
		await notify(logger);
	}

	// These commands uses the logging and user config. All commands are assumed to have been handled
	// by the end of this switch statement.
	switch (cmd) {
		case 'add': {
			const [{ add }, { TinyexecCommandExecutor }] = await Promise.all([
				import('./add/index.js'),
				import('./infra/tinyexec-command-executor.js'),
			]);
			const packages = flags._.slice(3) as string[];
			await add(packages, { flags, commandExecutor: new TinyexecCommandExecutor() });
			return;
		}
		case 'dev': {
			const { dev } = await import('./dev/index.js');
			const server = await dev({ flags });
			if (server) {
				return await new Promise(() => {}); // lives forever
			}
			return;
		}
		case 'build': {
			const { build } = await import('./build/index.js');
			await build({ flags });
			return;
		}
		case 'preview': {
			const { preview } = await import('./preview/index.js');
			const server = await preview({ flags });
			if (server) {
				return await server.closed(); // keep alive until the server is closed
			}
			return;
		}
		case 'check': {
			const { check } = await import('./check/index.js');
			const { exitOnEpipe, flushAndExit } = await import('./flush-and-exit.js');
			exitOnEpipe();
			const checkServer = await check(flags);
			if (typeof checkServer === 'boolean') {
				return await flushAndExit(checkServer ? 1 : 0);
			} else if (flags.watch) {
				return await new Promise(() => {}); // lives forever
			} else {
				return await flushAndExit(0);
			}
		}
	}

	// No command handler matched! This is unexpected.
	throw new Error(`Error running ${cmd} -- no command found.`);
}

/** The primary CLI action */
export async function cli(argv: string[]) {
	const flags = new MriCliArgumentParser().parse(argv);
	const cmd = resolveCommand(flags);
	try {
		await runCommand(cmd, flags);
	} catch (err) {
		const { throwAndExit } = await import('./throw-and-exit.js');
		await throwAndExit(cmd, err);
	}
}
