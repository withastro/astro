import { NonZeroExitError, x } from 'tinyexec';
import { CommandExecutionError } from '../errors.js';
import type { CommandExecutor, CommandExecutorOptions } from '../definitions.js';

export class TinyexecCommandExecutor implements CommandExecutor {
	async execute(
		command: string,
		args?: Array<string>,
		options?: CommandExecutorOptions,
	): Promise<{ stdout: string }> {
		const proc = x(command, args, {
			throwOnError: true,
			nodeOptions: {
				cwd: options?.cwd,
				env: options?.env,
				stdio: options?.stdio,
			},
		});
		if (options?.input) {
			proc.process?.stdin?.end(options.input);
		}
		return await proc.then(
			(o) => o,
			(e) => {
				if (e instanceof NonZeroExitError) {
					const fullCommand = args?.length
						? `${command} ${args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`
						: command;
					const message = `The command \`${fullCommand}\` exited with code ${e.exitCode}`;
					throw new CommandExecutionError(message, {
						exitCode: e.exitCode,
						cause: e.cause,
						stderr: e.output?.stderr,
						stdout: e.output?.stdout,
					});
				}
				throw e;
			},
		);
	}
}
