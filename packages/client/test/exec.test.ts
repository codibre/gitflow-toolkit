import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import {
  CliAbortedError,
  CliProtocolError,
  CliTimeoutError,
  GitflowCommandError,
  GitflowUsageError,
} from '../src/errors.js';
import { runCommand, type RunCommandOptions } from '../src/exec.js';
import { canonicalPath } from '../src/paths.js';
import { BASH, envelope, FAKE_CLI, readLog, tempDir } from './fake.js';

function options(env: Record<string, string>, overrides: Partial<RunCommandOptions> = {}): RunCommandOptions {
  return {
    bash: BASH,
    cli: FAKE_CLI,
    command: 'status',
    args: [],
    cwd: tempDir(),
    env: { ...process.env, ...env },
    ...overrides,
  };
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a failure');
}

describe('runCommand', () => {
  it('passes the arguments verbatim, appends --json and runs in cwd without a shell', async () => {
    const dir = tempDir();
    const cwd = path.join(dir, 'repo with spaces é');
    mkdirSync(cwd);
    // Read by the MSYS2 runtime for an unquoted @args, and matched by *.
    writeFileSync(path.join(cwd, 'args'), 'injected\n');
    const log = path.join(dir, 'log');
    // Windows: what Git for Windows bash (MSYS2 runtime) would quote, glob,
    // expand or read from a file if the command line were built for MSVCRT.
    const args = [
      'feat',
      'a b',
      'x;touch pwned',
      '$(touch pwned)',
      '`id`',
      "'quoted'",
      "it's",
      'say "hi"',
      'C:\\dir\\',
      'a\\"b',
      '',
      '*',
      '{a,b}',
      '~',
      '@args',
      '%PATH%',
      'ação nova',
    ];

    await runCommand(
      options(
        { FAKE_GITFLOW_LOG: log, FAKE_GITFLOW_STDOUT: envelope({ command: 'start' }) },
        { command: 'start', args, cwd },
      ),
    );

    const [run] = readLog(log);
    expect(run?.args).toEqual(['start', ...args, '--json']);
    // Git Bash prints $PWD as /c/...: compared in the form the client returns paths in.
    expect(canonicalPath(run?.cwd ?? '')).toBe(process.platform === 'win32' ? realpathSync.native(cwd) : realpathSync(cwd));
    expect(existsSync(path.join(cwd, 'pwned'))).toBe(false);
  });

  it('sets GIT_TERMINAL_PROMPT=0 and otherwise inherits the environment', async () => {
    const log = path.join(tempDir(), 'log');

    await runCommand(
      options({ FAKE_GITFLOW_LOG: log, GIT_TERMINAL_PROMPT: '1', FAKE_GITFLOW_STDOUT: envelope({}) }),
    );

    expect(readLog(log)[0]?.prompt).toBe('0');
  });

  it('returns the result, warnings and stderr of a successful run', async () => {
    const outcome = await runCommand(
      options({
        FAKE_GITFLOW_STDOUT: `${envelope({ result: { branch: 'main' }, warnings: ['careful'] })}\n`,
        FAKE_GITFLOW_STDERR: 'gitflow: warning: careful',
      }),
    );

    expect(outcome.result).toEqual({ branch: 'main' });
    expect(outcome.warnings).toEqual(['careful']);
    expect(outcome.stderr).toBe('gitflow: warning: careful\n');
  });

  it('throws GitflowCommandError with the partial result on ok:false and exit 1', async () => {
    const error = await failure(
      runCommand(
        options(
          {
            FAKE_GITFLOW_STDOUT: envelope({
              command: 'start',
              ok: false,
              exitCode: 1,
              result: { branch: 'release/1.5.0', pushed: false },
              warnings: ['w'],
              error: { message: 'push failed' },
            }),
            FAKE_GITFLOW_STDERR: 'gitflow: error: push failed',
            FAKE_GITFLOW_EXIT: '1',
          },
          { command: 'start' },
        ),
      ),
    );

    expect(error).toBeInstanceOf(GitflowCommandError);
    expect(error).not.toBeInstanceOf(GitflowUsageError);
    const commandError = error as GitflowCommandError;
    expect(commandError.message).toBe('push failed');
    expect(commandError.exitCode).toBe(1);
    expect(commandError.command).toBe('start');
    expect(commandError.result).toEqual({ branch: 'release/1.5.0', pushed: false });
    expect(commandError.warnings).toEqual(['w']);
    expect(commandError.stderr).toBe('gitflow: error: push failed\n');
  });

  it('throws GitflowUsageError on exit code 2', async () => {
    const error = await failure(
      runCommand(
        options({
          FAKE_GITFLOW_STDOUT: envelope({ ok: false, exitCode: 2, error: { message: 'usage: gitflow status' } }),
          FAKE_GITFLOW_EXIT: '2',
        }),
      ),
    );

    expect(error).toBeInstanceOf(GitflowUsageError);
    expect((error as GitflowUsageError).message).toBe('usage: gitflow status');
  });

  it.each([
    ['empty stdout', '', /stdout is empty/],
    ['text instead of JSON', 'gitflow: error: boom', /not a JSON document/],
    ['two documents', `${envelope({})}\n${envelope({})}`, /not a JSON document/],
    ['an array', '[]', /not a gitflow JSON envelope/],
    ['an unknown schemaVersion', envelope({ schemaVersion: 2 }), /unsupported schemaVersion 2/],
    ['another command', envelope({ command: 'tag' }), /expected command 'status'/],
    ['a result that is not an object', envelope({ result: [] }), /not a gitflow JSON envelope/],
    ['ok:false without an error', envelope({ ok: false, exitCode: 1 }), /not a gitflow JSON envelope/],
  ])('throws CliProtocolError on %s', async (_label, stdout, reason) => {
    const error = await failure(
      runCommand(options({ FAKE_GITFLOW_STDOUT: stdout, FAKE_GITFLOW_STDERR: 'some stderr', FAKE_GITFLOW_EXIT: '1' })),
    );

    expect(error).toBeInstanceOf(CliProtocolError);
    expect((error as CliProtocolError).message).toMatch(reason);
    expect((error as CliProtocolError).message).toContain('some stderr');
  });

  it('throws CliProtocolError naming the signal when the CLI is killed', async () => {
    const error = await failure(runCommand(options({ FAKE_GITFLOW_SIGNAL: 'KILL' })));

    expect(error).toBeInstanceOf(CliProtocolError);
    // Windows has no signals: the MSYS2 runtime exits with 9 << 8, read back as SIGKILL.
    expect((error as CliProtocolError).message).toContain('killed by SIGKILL');
  });

  it('kills the CLI and its children and throws CliTimeoutError on timeout', async () => {
    const marker = path.join(tempDir(), 'marker');

    const error = await failure(
      runCommand(options({ FAKE_GITFLOW_SLEEP: '1', FAKE_GITFLOW_MARKER: marker }, { timeoutMs: 200 })),
    );

    expect(error).toBeInstanceOf(CliTimeoutError);
    expect((error as CliTimeoutError).timeoutMs).toBe(200);
    await delay(1500);
    expect(existsSync(marker)).toBe(false);
  });

  it('kills the CLI and throws CliAbortedError when the signal fires', async () => {
    const marker = path.join(tempDir(), 'marker');
    const controller = new AbortController();

    const pending = failure(
      runCommand(options({ FAKE_GITFLOW_SLEEP: '1', FAKE_GITFLOW_MARKER: marker }, { signal: controller.signal })),
    );
    setTimeout(() => controller.abort(), 200);
    const error = await pending;

    expect(error).toBeInstanceOf(CliAbortedError);
    await delay(1500);
    expect(existsSync(marker)).toBe(false);
  });

  it('throws CliAbortedError without running when the signal already fired', async () => {
    const log = path.join(tempDir(), 'log');

    const error = await failure(
      runCommand(options({ FAKE_GITFLOW_LOG: log }, { signal: AbortSignal.abort() })),
    );

    expect(error).toBeInstanceOf(CliAbortedError);
    expect(existsSync(log)).toBe(false);
  });
});
