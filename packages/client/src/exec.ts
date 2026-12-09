import { type ChildProcess, spawn } from 'node:child_process';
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
import { msysSignal, quoteMsysArgument, quoteWindowsProgram, taskkillPath } from './windows.js';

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

/** What runCli asks the runtime to start: spawn's options, passed through as given. */
export interface SpawnRequest {
  cwd?: string | undefined;
  env: NodeJS.ProcessEnv;
  windowsHide: boolean;
  /** POSIX: the CLI gets its own process group, so a timeout or abort also stops git and gh. */
  detached: boolean;
  /** Windows: the command line is built here, with the quoting bash's runtime reads. */
  windowsVerbatimArguments: boolean;
  /** Windows: the program name at the start of the command line (libuv puts args[0] there). */
  argv0?: string | undefined;
}

/** How runCli starts and stops processes; replaced in tests. */
export interface ProcessRuntime {
  platform: NodeJS.Platform;
  /** The caller's own environment (where taskkill.exe is looked up). */
  env: Record<string, string | undefined>;
  /** child_process.spawn (no shell) with stdin ignored and stdout/stderr piped. */
  spawn(file: string, args: readonly string[], options: SpawnRequest): ChildProcess;
  /** process.kill: a negative pid signals the process group. */
  kill(pid: number, signal: NodeJS.Signals): void;
}

// spawn, not execFile: execFile passes only some options on to spawn and
// drops detached and argv0.
export const nodeRuntime: ProcessRuntime = {
  platform: process.platform,
  env: process.env,
  spawn: (file, args, options) => spawn(file, args, { ...options, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }),
  kill: (pid, signal) => {
    process.kill(pid, signal);
  },
};

/** The program, arguments and spawn options that run `<bash> <cli> <args...>`. */
export interface CliInvocation {
  file: string;
  args: string[];
  detached: boolean;
  windowsVerbatimArguments: boolean;
  argv0?: string | undefined;
}

export function cliInvocation(bash: string, cli: string, args: readonly string[], platform: NodeJS.Platform): CliInvocation {
  const argv = [toBashScriptPath(cli, platform), ...args];
  if (platform !== 'win32') {
    return { file: bash, args: argv, detached: true, windowsVerbatimArguments: false };
  }
  // Node.js quotes for the MSVCRT rules, which Git for Windows bash (MSYS2
  // runtime) reads differently, e.g. 'x' arrives as x.
  return {
    file: bash,
    args: argv.map(quoteMsysArgument),
    detached: false,
    windowsVerbatimArguments: true,
    argv0: quoteWindowsProgram(bash),
  };
}

/**
 * The Windows command line libuv builds for a spawn request: with
 * windowsVerbatimArguments, argv0 (or the file) and the arguments joined
 * by spaces, unquoted.
 */
export function verbatimCommandLine(invocation: CliInvocation): string {
  return [invocation.argv0 ?? invocation.file, ...invocation.args].join(' ');
}

/**
 * Runs `<bash> <cli> <args...>` with spawn (no shell). Resolves with the
 * output whatever the exit code; rejects only when the process could not
 * run, timed out, was aborted or printed more than 16 MiB.
 */
export function runCli(
  bash: string,
  cli: string,
  args: readonly string[],
  options: ProcessOptions,
  runtime: ProcessRuntime = nodeRuntime,
): Promise<ProcessOutput> {
  if (options.signal?.aborted) {
    return Promise.reject(new CliAbortedError());
  }
  let invocation: CliInvocation;
  try {
    invocation = cliInvocation(bash, cli, args, runtime.platform);
  } catch (error) {
    return Promise.reject(error);
  }
  const { file, args: argv, ...spawnOptions } = invocation;
  const request: SpawnRequest = {
    cwd: options.cwd,
    env: { ...(options.env ?? process.env), GIT_TERMINAL_PROMPT: '0' },
    windowsHide: true,
    ...spawnOptions,
  };

  return new Promise((resolve, reject) => {
    let stopped: GitflowError | undefined;
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let size = 0;

    const text = (chunks: Buffer[]): string => Buffer.concat(chunks).toString('utf8');
    const finish = (settle: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      options.signal?.removeEventListener('abort', onAbort);
      settle();
    };
    const stop = (reason: GitflowError): void => {
      if (stopped === undefined) {
        stopped = reason;
        killTree(child, runtime);
      }
    };
    const onAbort = (): void => stop(new CliAbortedError());

    let child: ChildProcess;
    try {
      child = runtime.spawn(file, argv, request);
    } catch (error) {
      reject(new GitflowError(`cannot run ${bash}: ${(error as Error).message}`, { cause: error }));
      return;
    }
    const collect = (chunks: Buffer[]) => (chunk: Buffer | string): void => {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      size += buffer.length;
      if (size > MAX_BUFFER) {
        stop(new CliProtocolError({ reason: `output larger than ${MAX_BUFFER} bytes`, stdout: text(stdout), stderr: text(stderr) }));
        return;
      }
      chunks.push(buffer);
    };
    child.stdout?.on('data', collect(stdout));
    child.stderr?.on('data', collect(stderr));
    child.on('error', (error) => {
      // The process could not start (or be signalled): no 'close' may follow.
      if (stopped === undefined) {
        finish(() => reject(new GitflowError(`cannot run ${bash}: ${error.message}`, { cause: error })));
      }
    });
    child.on('close', (code: number | null, signal: NodeJS.Signals | null) => {
      finish(() => {
        if (stopped !== undefined) {
          reject(stopped);
          return;
        }
        resolve(exitOutput(text(stdout), text(stderr), code, signal, runtime.platform));
      });
    });

    options.signal?.addEventListener('abort', onAbort, { once: true });
    if (options.timeoutMs !== undefined) {
      const timeoutMs = options.timeoutMs;
      timer = setTimeout(() => stop(new CliTimeoutError(timeoutMs)), timeoutMs);
    }
  });
}

// Windows has no signals: the MSYS2 runtime reports a death by signal in
// the exit code, read back here so callers see the same as on POSIX.
function exitOutput(
  stdout: string,
  stderr: string,
  exitCode: number | null,
  signal: NodeJS.Signals | null,
  platform: NodeJS.Platform,
): ProcessOutput {
  const msys = platform === 'win32' && signal === null ? msysSignal(exitCode) : undefined;
  if (msys !== undefined) {
    return { stdout, stderr, exitCode: null, signal: msys };
  }
  return { stdout, stderr, exitCode, signal };
}

/**
 * Stops the CLI and what it started (git, gh). POSIX: SIGTERM to its
 * process group. Windows: `taskkill /T /F` on its process tree, as killing
 * Git for Windows' bash.exe alone leaves its children running.
 */
function killTree(child: ChildProcess, runtime: ProcessRuntime): void {
  const { pid } = child;
  if (pid === undefined) {
    child.kill();
    return;
  }
  try {
    if (runtime.platform !== 'win32') {
      runtime.kill(-pid, 'SIGTERM');
      return;
    }
    const taskkill = runtime.spawn(taskkillPath(runtime.env), ['/PID', String(pid), '/T', '/F'], {
      env: runtime.env,
      windowsHide: true,
      detached: false,
      windowsVerbatimArguments: false,
    });
    taskkill.on('error', () => child.kill());
    taskkill.on('close', (code: number | null) => {
      if (code !== 0) {
        child.kill();
      }
    });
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
export async function runCommand<R>(options: RunCommandOptions, runtime: ProcessRuntime = nodeRuntime): Promise<CommandOutcome<R>> {
  const output = await runCli(options.bash, options.cli, [...options.command.split(' '), ...options.args, '--json'], options, runtime);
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
    throw protocolError(`stdout is empty (${exitDescription(output)})`);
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

function exitDescription(output: ProcessOutput): string {
  if (output.signal) {
    return `killed by ${output.signal}`;
  }
  // Exit statuses fit in a byte; larger codes come from Windows, e.g. an
  // NTSTATUS such as 0xC000013A when the process was terminated.
  if (output.exitCode !== null && output.exitCode > 0xff) {
    return `terminated with exit code ${output.exitCode} (0x${output.exitCode.toString(16).toUpperCase()})`;
  }
  return `exit code ${output.exitCode}`;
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
