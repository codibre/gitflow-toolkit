import type { CommandName } from './types.js';

// Each class sets `name` to a literal (bundlers may rename classes) and
// fixes the prototype so `instanceof` survives down-levelled builds.

/** Base class of every error thrown by the client. */
export class GitflowError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'GitflowError';
  }
}

export class CliNotFoundError extends GitflowError {
  readonly tried: readonly string[];

  constructor(tried: readonly string[]) {
    super(
      `gitflow CLI not found; tried: ${tried.join(', ')}. ` +
        'Install it (https://github.com/codibre/gitflow-toolkit#installation) or set its path.',
    );
    this.name = 'CliNotFoundError';
    this.tried = tried;
  }
}

export class BashNotFoundError extends GitflowError {
  readonly tried: readonly string[];

  constructor(tried: readonly string[]) {
    super(
      `bash not found; tried: ${tried.join(', ')}. ` +
        'On Windows install Git for Windows (https://gitforwindows.org) or set the path to its bash.exe.',
    );
    this.name = 'BashNotFoundError';
    this.tried = tried;
  }
}

export class CliVersionError extends GitflowError {
  readonly cliPath: string;
  readonly found: string;
  readonly required: string;

  constructor(details: { cliPath: string; found: string; required: string }) {
    super(
      `gitflow ${details.required} or later is required, found '${details.found}' at ${details.cliPath}. ` +
        'Update it by running install.sh again (or check out a newer tag).',
    );
    this.name = 'CliVersionError';
    this.cliPath = details.cliPath;
    this.found = details.found;
    this.required = details.required;
  }
}

const EXCERPT_LENGTH = 200;

function excerpt(text: string): string {
  return text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH)}…` : text;
}

/** The CLI did not print the JSON document the client expects. */
export class CliProtocolError extends GitflowError {
  readonly stdout: string;
  readonly stderr: string;

  constructor(details: { reason: string; stdout: string; stderr: string }) {
    super(
      `unexpected output from gitflow: ${details.reason}; ` +
        `stdout: ${JSON.stringify(excerpt(details.stdout))}; stderr: ${JSON.stringify(excerpt(details.stderr))}`,
    );
    this.name = 'CliProtocolError';
    this.stdout = details.stdout;
    this.stderr = details.stderr;
  }
}

export class CliTimeoutError extends GitflowError {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`gitflow did not finish within ${timeoutMs} ms and was stopped`);
    this.name = 'CliTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export class CliAbortedError extends GitflowError {
  constructor() {
    super('gitflow was cancelled and stopped');
    this.name = 'CliAbortedError';
  }
}

export interface CommandErrorDetails {
  command: CommandName;
  exitCode: number;
  /** The text the CLI prints after `gitflow: error: `. */
  message: string;
  /** Fields already known when the command failed. */
  result: Record<string, unknown>;
  warnings: readonly string[];
  stderr: string;
}

/** The CLI ran and reported a failure (`ok: false`). */
export class GitflowCommandError extends GitflowError {
  readonly command: CommandName;
  readonly exitCode: number;
  readonly result: Record<string, unknown>;
  readonly warnings: readonly string[];
  readonly stderr: string;

  constructor(details: CommandErrorDetails) {
    super(details.message);
    this.name = 'GitflowCommandError';
    this.command = details.command;
    this.exitCode = details.exitCode;
    this.result = details.result;
    this.warnings = details.warnings;
    this.stderr = details.stderr;
  }
}

/** Exit code 2: the arguments were rejected. */
export class GitflowUsageError extends GitflowCommandError {
  constructor(details: Omit<CommandErrorDetails, 'exitCode'>) {
    super({ ...details, exitCode: 2 });
    this.name = 'GitflowUsageError';
  }
}
