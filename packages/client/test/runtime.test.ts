import type { ChildProcess, ExecFileException, ExecFileOptionsWithStringEncoding } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { CliAbortedError, CliTimeoutError } from '../src/errors.js';
import { cliInvocation, type ProcessRuntime, runCli } from '../src/exec.js';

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
    });
  });
});

describe('runCli with a fake runtime', () => {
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

});
