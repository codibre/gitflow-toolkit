import { type ChildProcess, execFile, type ExecFileOptionsWithStringEncoding } from 'node:child_process';
import { toBashScriptPath } from './bash.js';
import {
  CliAbortedError,
  CliProtocolError,
  CliTimeoutError,
  GitflowCommandError,
  GitflowError,
  GitflowUsageError,
} from './errors.js';
import { type CommandName, type GitflowEnvelope, SUPPORTED_SCHEMA_VERSIONS } from './types.js';

const MAX_BUFFER = 16 * 1024 * 1024;

export interface ProcessOptions {
  /** Working directory of the CLI (the repository). */
  cwd?: string | undefined;
  /** Environment of the child; defaults to the caller's. */
  env?: NodeJS.ProcessEnv | undefined;
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}

export interface ProcessOutput {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
}

/**
 * Runs `<bash> <cli> <args...>` with execFile (no shell). Resolves with the
 * output whatever the exit code; rejects only when the process could not
 * run, timed out or was aborted.
 */
export function runCli(bash: string, cli: string, args: readonly string[], options: ProcessOptions): Promise<ProcessOutput> {
  if (options.signal?.aborted) {
    return Promise.reject(new CliAbortedError());
  }
  const posix = process.platform !== 'win32';

  // execFile hands its options to spawn: `detached` puts the CLI in its own
  // process group on POSIX, so a timeout or abort also stops git and gh.
  const execOptions: ExecFileOptionsWithStringEncoding & { detached: boolean } = {
    cwd: options.cwd,
    env: { ...(options.env ?? process.env), GIT_TERMINAL_PROMPT: '0' },
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER,
    windowsHide: true,
    detached: posix,
  };

  return new Promise((resolve, reject) => {
    let stopped: GitflowError | undefined;
    let timer: NodeJS.Timeout | undefined;

    const stop = (reason: GitflowError): void => {
      if (stopped === undefined) {
        stopped = reason;
        killTree(child, posix);
      }
    };
    const onAbort = (): void => stop(new CliAbortedError());
    const cleanup = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      options.signal?.removeEventListener('abort', onAbort);
    };

    const child = execFile(
      bash,
      [toBashScriptPath(cli, process.platform), ...args],
      execOptions,
      (error, stdout, stderr) => {
        cleanup();
        if (stopped !== undefined) {
          reject(stopped);
          return;
        }
        if (error === null) {
          resolve({ stdout, stderr, exitCode: 0, signal: null });
          return;
        }
        if (typeof error.code === 'number' || error.signal) {
          resolve({
            stdout,
            stderr,
            exitCode: typeof error.code === 'number' ? error.code : null,
            signal: error.signal ?? null,
          });
          return;
        }
        if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
          reject(new CliProtocolError({ reason: `output larger than ${MAX_BUFFER} bytes`, stdout, stderr }));
          return;
        }
        reject(new GitflowError(`cannot run ${bash}: ${error.message}`, { cause: error }));
      },
    );

    options.signal?.addEventListener('abort', onAbort, { once: true });
    if (options.timeoutMs !== undefined) {
      const timeoutMs = options.timeoutMs;
      timer = setTimeout(() => stop(new CliTimeoutError(timeoutMs)), timeoutMs);
    }
  });
}

function killTree(child: ChildProcess, posix: boolean): void {
  try {
    if (posix && child.pid !== undefined) {
      process.kill(-child.pid, 'SIGTERM');
    } else {
      child.kill();
    }
  } catch {
    child.kill();
  }
}

export interface RunCommandOptions extends ProcessOptions {
  bash: string;
  cli: string;
  command: CommandName;
  args: readonly string[];
  /** Receives the raw process output before it is parsed. */
  onOutput?: ((output: ProcessOutput) => void) | undefined;
}

export interface CommandOutcome<R> {
  result: R;
  warnings: string[];
  stderr: string;
}

/**
 * Runs `gitflow <command> <args...> --json` and returns the envelope's
 * result. Throws GitflowCommandError (GitflowUsageError for exit code 2)
 * when the CLI reports a failure and CliProtocolError when its output is
 * not a valid envelope.
 */
export async function runCommand<R>(options: RunCommandOptions): Promise<CommandOutcome<R>> {
  const output = await runCli(options.bash, options.cli, [options.command, ...options.args, '--json'], options);
  options.onOutput?.(output);
  const envelope = parseEnvelope(options.command, output);

  if (envelope.ok) {
    return { result: envelope.result as R, warnings: envelope.warnings, stderr: output.stderr };
  }
  const details = {
    command: options.command,
    message: envelope.error?.message ?? '',
    result: envelope.result as Record<string, unknown>,
    warnings: envelope.warnings,
    stderr: output.stderr,
  };
  if (envelope.exitCode === 2) {
    throw new GitflowUsageError(details);
  }
  throw new GitflowCommandError({ ...details, exitCode: envelope.exitCode });
}

function parseEnvelope(command: CommandName, output: ProcessOutput): GitflowEnvelope {
  const protocolError = (reason: string): CliProtocolError =>
    new CliProtocolError({ reason, stdout: output.stdout, stderr: output.stderr });

  if (output.stdout.trim() === '') {
    const exit = output.signal ? `killed by ${output.signal}` : `exit code ${output.exitCode}`;
    throw protocolError(`stdout is empty (${exit})`);
  }
  let document: unknown;
  try {
    document = JSON.parse(output.stdout);
  } catch {
    throw protocolError('stdout is not a JSON document');
  }
  if (!isRecord(document)) {
    throw protocolError('stdout is not a gitflow JSON envelope');
  }
  if (!SUPPORTED_SCHEMA_VERSIONS.includes(document.schemaVersion as number)) {
    throw protocolError(`unsupported schemaVersion ${JSON.stringify(document.schemaVersion)}`);
  }
  if (document.command !== command) {
    throw protocolError(`expected command '${command}', got ${JSON.stringify(document.command)}`);
  }
  if (!isEnvelope(document)) {
    throw protocolError('stdout is not a gitflow JSON envelope');
  }
  return document;
}

function isEnvelope(document: Record<string, unknown>): document is Record<string, unknown> & GitflowEnvelope {
  const { ok, exitCode, result, warnings, error } = document;
  if (typeof ok !== 'boolean' || typeof exitCode !== 'number' || !isRecord(result)) {
    return false;
  }
  if (!Array.isArray(warnings) || !warnings.every((warning) => typeof warning === 'string')) {
    return false;
  }
  if (ok) {
    return error === null;
  }
  return isRecord(error) && typeof error.message === 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
