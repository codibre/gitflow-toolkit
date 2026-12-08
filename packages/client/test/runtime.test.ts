import type { ChildProcess, ExecFileException, ExecFileOptionsWithStringEncoding } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { CliAbortedError, CliProtocolError, CliTimeoutError, GitflowError } from '../src/errors.js';
import { cliInvocation, type ProcessRuntime, runCli, runCommand } from '../src/exec.js';
import { envelope } from './fake.js';

// runCli with a fake runtime: the Windows code paths, checked on every OS.

type Callback = (error: ExecFileException | null, stdout: string, stderr: string) => void;

interface Run {
  file: string;
  args: readonly string[];
  options: ExecFileOptionsWithStringEncoding & { detached?: boolean; argv0?: string };
  callback: Callback;
  child: { pid: number | undefined; kill: ReturnType<typeof vi.fn> };
}

function fakeRuntime(platform: NodeJS.Platform, pid: number | null = 4242) {
  const runs: Run[] = [];
  const kill = vi.fn<(pid: number, signal: NodeJS.Signals) => void>();
  const runtime: ProcessRuntime = {
    platform,
    env: { SystemRoot: 'C:\\Windows' },
    execFile: (file, args, options, callback) => {
      const child = { pid: pid === null ? undefined : pid + runs.length, kill: vi.fn() };
      runs.push({ file, args, options, callback, child });
      return child as unknown as ChildProcess;
    },
    kill,
  };
  return { runtime, runs, kill };
}

function exitError(code: number | null, signal: NodeJS.Signals | null = null): ExecFileException {
  return Object.assign(new Error('Command failed'), { code: code ?? undefined, signal: signal ?? undefined }) as ExecFileException;
}

const WINDOWS_BASH = 'C:\\Program Files\\Git\\bin\\bash.exe';
const WINDOWS_CLI = 'C:\\Users\\me\\gitflow toolkit\\bin\\gitflow';

describe('cliInvocation', () => {
  it('POSIX: bash runs the CLI with the arguments as given, in its own process group', () => {
    expect(cliInvocation('/bin/bash', '/opt/gitflow', ['start', "'x'"], 'linux')).toEqual({
      file: '/bin/bash',
      args: ['/opt/gitflow', 'start', "'x'"],
      detached: true,
      windowsVerbatimArguments: false,
    });
  });

  it('Windows: builds the command line for the MSYS2 runtime of Git for Windows bash', () => {
    expect(cliInvocation(WINDOWS_BASH, WINDOWS_CLI, ['start', 'feat', "'x'", 'a b'], 'win32')).toEqual({
      file: WINDOWS_BASH,
      args: ['"C:/Users/me/gitflow toolkit/bin/gitflow"', 'start', 'feat', `"'x'"`, '"a b"'],
      detached: false,
      windowsVerbatimArguments: true,
      argv0: `"${WINDOWS_BASH}"`,
    });
  });
});

describe('runCli with a fake runtime', () => {
  it('Windows: passes the verbatim command line and argv0 to execFile', async () => {
    const { runtime, runs } = fakeRuntime('win32');

    const pending = runCli(WINDOWS_BASH, WINDOWS_CLI, ['--version'], { cwd: 'C:\\repo' }, runtime);
    runs[0]?.callback(null, '0.4.0\n', '');

    await expect(pending).resolves.toEqual({ stdout: '0.4.0\n', stderr: '', exitCode: 0, signal: null });
    expect(runs[0]?.file).toBe(WINDOWS_BASH);
    expect(runs[0]?.args).toEqual(['"C:/Users/me/gitflow toolkit/bin/gitflow"', '--version']);
    expect(runs[0]?.options).toMatchObject({
      cwd: 'C:\\repo',
      windowsVerbatimArguments: true,
      argv0: `"${WINDOWS_BASH}"`,
      detached: false,
      windowsHide: true,
    });
    expect(runs[0]?.options.env?.GIT_TERMINAL_PROMPT).toBe('0');
  });

  it('Windows: rejects an argument the runtime cannot receive without spawning', async () => {
    const { runtime, runs } = fakeRuntime('win32');

    await expect(runCli(WINDOWS_BASH, WINDOWS_CLI, ['x y'.repeat(5000)], {}, runtime)).rejects.toBeInstanceOf(GitflowError);
    expect(runs).toHaveLength(0);
  });

  it('Windows: kills the process tree with taskkill on timeout and rejects once the CLI exits', async () => {
    vi.useFakeTimers();
    try {
      const { runtime, runs } = fakeRuntime('win32');
      const pending = runCli(WINDOWS_BASH, WINDOWS_CLI, ['status'], { timeoutMs: 200 }, runtime);
      const settled = pending.catch((error: unknown) => error);

      await vi.advanceTimersByTimeAsync(200);

      expect(runs).toHaveLength(2);
      expect(runs[1]?.file).toBe('C:\\Windows\\System32\\taskkill.exe');
      expect(runs[1]?.args).toEqual(['/PID', '4242', '/T', '/F']);
      expect(runs[1]?.options.windowsHide).toBe(true);
      expect(runs[1]?.options.shell).toBeUndefined();
      runs[1]?.callback(null, '', '');
      expect(runs[0]?.child.kill).not.toHaveBeenCalled();

      runs[0]?.callback(exitError(1), '', '');
      const error = await settled;
      expect(error).toBeInstanceOf(CliTimeoutError);
      expect((error as CliTimeoutError).timeoutMs).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it('Windows: falls back to killing bash when taskkill fails', async () => {
    const { runtime, runs } = fakeRuntime('win32');
    const controller = new AbortController();
    const pending = runCli(WINDOWS_BASH, WINDOWS_CLI, ['status'], { signal: controller.signal }, runtime);
    const settled = pending.catch((error: unknown) => error);

    controller.abort();
    runs[1]?.callback(exitError(128), '', 'ERROR: not found');

    expect(runs[0]?.child.kill).toHaveBeenCalledTimes(1);
    runs[0]?.callback(exitError(1), '', '');
    await expect(settled).resolves.toBeInstanceOf(CliAbortedError);
  });

  it('POSIX: signals the process group on abort', async () => {
    const { runtime, runs, kill } = fakeRuntime('linux');
    const controller = new AbortController();
    const pending = runCli('/bin/bash', '/opt/gitflow', ['status'], { signal: controller.signal }, runtime);
    const settled = pending.catch((error: unknown) => error);

    controller.abort();

    expect(kill).toHaveBeenCalledWith(-4242, 'SIGTERM');
    expect(runs).toHaveLength(1);
    runs[0]?.callback(exitError(null, 'SIGTERM'), '', '');
    await expect(settled).resolves.toBeInstanceOf(CliAbortedError);
  });

  it('kills bash directly when it has no pid', async () => {
    const { runtime, runs, kill } = fakeRuntime('win32', null);
    const controller = new AbortController();
    const settled = runCli(WINDOWS_BASH, WINDOWS_CLI, ['status'], { signal: controller.signal }, runtime).catch(
      (error: unknown) => error,
    );

    controller.abort();

    expect(runs).toHaveLength(1);
    expect(kill).not.toHaveBeenCalled();
    expect(runs[0]?.child.kill).toHaveBeenCalledTimes(1);
    runs[0]?.callback(exitError(1), '', '');
    await expect(settled).resolves.toBeInstanceOf(CliAbortedError);
  });

  it.each<[NodeJS.Platform, number, NodeJS.Signals | null, number | null]>([
    ['win32', 2304, 'SIGKILL', null],
    ['win32', 1, null, 1],
    ['linux', 2304, null, 2304],
  ])('%s: reads exit code %s as signal %s', async (platform, code, signal, exitCode) => {
    const { runtime, runs } = fakeRuntime(platform);

    const pending = runCli('bash', 'gitflow', ['status'], {}, runtime);
    runs[0]?.callback(exitError(code), '', '');

    await expect(pending).resolves.toEqual({ stdout: '', stderr: '', exitCode, signal });
  });
});

describe('runCommand failure messages', () => {
  async function protocolError(platform: NodeJS.Platform, code: number): Promise<CliProtocolError> {
    const { runtime, runs } = fakeRuntime(platform);
    const pending = runCommand({ bash: 'bash', cli: 'gitflow', command: 'status', args: [] }, runtime);
    runs[0]?.callback(exitError(code), '', '');
    const error = await pending.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CliProtocolError);
    return error as CliProtocolError;
  }

  it('names the signal of an MSYS2 process killed on Windows', async () => {
    expect((await protocolError('win32', 2304)).message).toContain('killed by SIGKILL');
  });

  it('says a Windows process was terminated when its exit code is not a status', async () => {
    expect((await protocolError('win32', 0xc000013a)).message).toContain(
      'terminated with exit code 3221225786 (0xC000013A)',
    );
  });

  it('keeps plain exit codes as they are', async () => {
    const { runtime, runs } = fakeRuntime('linux');
    const pending = runCommand({ bash: 'bash', cli: 'gitflow', command: 'status', args: [] }, runtime);
    runs[0]?.callback(exitError(1), envelope({ ok: false, exitCode: 1, error: { message: 'boom' } }), '');

    await expect(pending).rejects.toMatchObject({ message: 'boom', exitCode: 1 });
  });
});
