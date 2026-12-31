export interface CommandExecutionErrorOptions extends ErrorOptions {
	exitCode: number;
	stdout?: string;
	stderr?: string;
}

export class CommandExecutionError extends Error {
	readonly exitCode: number;
	readonly stdout?: string;
	readonly stderr?: string;

	constructor(message: string, options: CommandExecutionErrorOptions) {
		const { exitCode, stdout, stderr, ...errorOptions } = options;
		super(message, errorOptions);
		this.name = 'CommandExecutionError';
		this.exitCode = exitCode;
		this.stdout = stdout;
		this.stderr = stderr;
	}
}
