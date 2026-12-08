import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { CliAbortedError, CliProtocolError, CliTimeoutError, GitflowError } from '../src/errors.js';
import { cliInvocation, nodeRuntime, type ProcessRuntime, runCli, runCommand, type SpawnRequest, verbatimCommandLine } from '../src/exec.js';
import { envelope } from './fake.js';
import { msysArgv } from './msys.js';

// runCli with a fake runtime: the Windows code paths, checked on every OS.

class FakeChild extends EventEmitter {
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  readonly kill = vi.fn();

  constructor(readonly pid: number | undefined) {
    super();
  }
}

interface Run {
  file: string;
  args: readonly string[];
  options: SpawnRequest;
  child: FakeChild;
  /** Prints the output, then closes the process with that exit code or signal. */
  exit(code: number | null, signal?: NodeJS.Signals | null, stdout?: string, stderr?: string): void;
}

function fakeRuntime(platform: NodeJS.Platform, pid: number | null = 4242) {
  const runs: Run[] = [];
  const kill = vi.fn<(pid: number, signal: NodeJS.Signals) => void>();
  const runtime: ProcessRuntime = {
    platform,
    env: { SystemRoot: 'C:\\Windows' },
    spawn: (file, args, options) => {
      const child = new FakeChild(pid === null ? undefined : pid + runs.length);
      runs.push({
        file,
        args,
        options,
        child,
        exit: (code, signal = null, stdout = '', stderr = '') => {
          if (stdout !== '') {
            child.stdout.emit('data', Buffer.from(stdout));
          }
          if (stderr !== '') {
            child.stderr.emit('data', Buffer.from(stderr));
          }
          child.emit('close', code, signal);
        },
      });
      return child as unknown as ChildProcess;
    },
    kill,
  };
  return { runtime, runs, kill };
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

describe('verbatimCommandLine', () => {
  const args = ['status', "'quoted'", 'a b', '', 'say "hi"', '*', '@args'];

  it('Windows: starts with the quoted bash path, so bash.exe gets every argument verbatim', () => {
    const line = verbatimCommandLine(cliInvocation(WINDOWS_BASH, WINDOWS_CLI, args, 'win32'));

    expect(line.startsWith(`"${WINDOWS_BASH}" "C:/Users/me/gitflow toolkit/bin/gitflow" status `)).toBe(true);
    expect(msysArgv(line)).toEqual([WINDOWS_BASH, 'C:/Users/me/gitflow toolkit/bin/gitflow', ...args]);
  });

  it('Windows: without argv0 the unquoted bash path would be split at its space', () => {
    const withoutArgv0 = { ...cliInvocation(WINDOWS_BASH, WINDOWS_CLI, args, 'win32'), argv0: undefined };

    expect(msysArgv(verbatimCommandLine(withoutArgv0)).slice(0, 2)).toEqual(['C:\\Program', 'Files\\Git\\bin\\bash.exe']);
  });
});

describe('runCli with a fake runtime', () => {
  it('POSIX: spawns bash in its own process group with the arguments as given', async () => {
    const { runtime, runs } = fakeRuntime('linux');

    const pending = runCli('/bin/bash', '/opt/gitflow', ['start', "'x'"], { cwd: '/repo' }, runtime);
    runs[0]?.exit(0, null, 'ok');

    await expect(pending).resolves.toEqual({ stdout: 'ok', stderr: '', exitCode: 0, signal: null });
    expect(runs[0]?.file).toBe('/bin/bash');
    expect(runs[0]?.args).toEqual(['/opt/gitflow', 'start', "'x'"]);
    expect(runs[0]?.options).toMatchObject({ cwd: '/repo', detached: true, windowsVerbatimArguments: false, windowsHide: true });
    expect(runs[0]?.options.argv0).toBeUndefined();
  });

  it('joins output split across chunks, multi-byte characters included', async () => {
    const { runtime, runs } = fakeRuntime('linux');
    const pending = runCli('bash', 'gitflow', ['status'], {}, runtime);
    const bytes = Buffer.from('ação');

    runs[0]?.child.stdout.emit('data', bytes.subarray(0, 2));
    runs[0]?.child.stdout.emit('data', bytes.subarray(2));
    runs[0]?.exit(0);

    await expect(pending).resolves.toMatchObject({ stdout: 'ação' });
  });

  it('kills the CLI and throws CliProtocolError when the output exceeds 16 MiB', async () => {
    const { runtime, runs, kill } = fakeRuntime('linux');
    const pending = runCli('bash', 'gitflow', ['status'], {}, runtime);

    runs[0]?.child.stdout.emit('data', Buffer.alloc(16 * 1024 * 1024, 'x'));
    expect(kill).not.toHaveBeenCalled();
    runs[0]?.child.stdout.emit('data', Buffer.from('y'));
    expect(kill).toHaveBeenCalledWith(-4242, 'SIGTERM');
    runs[0]?.exit(null, 'SIGTERM');

    const error = await pending.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CliProtocolError);
    expect((error as CliProtocolError).message).toContain('output larger than 16777216 bytes');
  });

  it('rejects with GitflowError when bash cannot be started', async () => {
    const { runtime, runs } = fakeRuntime('linux');
    const pending = runCli('/missing/bash', 'gitflow', ['status'], {}, runtime);

    runs[0]?.child.emit('error', Object.assign(new Error('spawn /missing/bash ENOENT'), { code: 'ENOENT' }));
    runs[0]?.exit(-2);

    await expect(pending).rejects.toThrow(GitflowError);
    await expect(pending).rejects.toThrow('cannot run /missing/bash: spawn /missing/bash ENOENT');
  });

  it('Windows: passes argv0 and windowsVerbatimArguments to spawn', async () => {
    const { runtime, runs } = fakeRuntime('win32');

    const pending = runCli(WINDOWS_BASH, WINDOWS_CLI, ['--version'], { cwd: 'C:\\repo' }, runtime);
    runs[0]?.exit(0, null, '0.4.0\n');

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
      expect(runs[1]?.options.windowsVerbatimArguments).toBe(false);
      runs[1]?.exit(0);
      expect(runs[0]?.child.kill).not.toHaveBeenCalled();

      runs[0]?.exit(1);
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
    runs[1]?.exit(128, null, '', 'ERROR: not found');

    expect(runs[0]?.child.kill).toHaveBeenCalledTimes(1);
    runs[0]?.exit(1);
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
    runs[0]?.exit(null, 'SIGTERM');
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
    runs[0]?.exit(1);
    await expect(settled).resolves.toBeInstanceOf(CliAbortedError);
  });

  it.each<[NodeJS.Platform, number, NodeJS.Signals | null, number | null]>([
    ['win32', 2304, 'SIGKILL', null],
    ['win32', 1, null, 1],
    ['linux', 2304, null, 2304],
  ])('%s: reads exit code %s as signal %s', async (platform, code, signal, exitCode) => {
    const { runtime, runs } = fakeRuntime(platform);

    const pending = runCli('bash', 'gitflow', ['status'], {}, runtime);
    runs[0]?.exit(code);

    await expect(pending).resolves.toEqual({ stdout: '', stderr: '', exitCode, signal });
  });
});

describe('runCommand failure messages', () => {
  async function protocolError(platform: NodeJS.Platform, code: number): Promise<CliProtocolError> {
    const { runtime, runs } = fakeRuntime(platform);
    const pending = runCommand({ bash: 'bash', cli: 'gitflow', command: 'status', args: [] }, runtime);
    runs[0]?.exit(code);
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
    runs[0]?.exit(1, null, envelope({ ok: false, exitCode: 1, error: { message: 'boom' } }));

    await expect(pending).rejects.toMatchObject({ message: 'boom', exitCode: 1 });
  });
});

describe('nodeRuntime', () => {
  function run(args: string[], options: Partial<SpawnRequest>): Promise<{ pid: number | undefined; stdout: string }> {
    const child = nodeRuntime.spawn(process.execPath, args, {
      env: process.env,
      windowsHide: true,
      detached: false,
      windowsVerbatimArguments: false,
      ...options,
    });
    let stdout = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    return new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', () => resolve({ pid: child.pid, stdout }));
    });
  }

  it('passes argv0 on to the process (execFile would drop it)', async () => {
    const { stdout } = await run(['-e', 'process.stdout.write(process.argv0)'], { argv0: 'gitflow-argv0-probe' });

    expect(stdout).toBe('gitflow-argv0-probe');
  });

  it.runIf(process.platform !== 'win32')('POSIX: starts a detached process as the leader of its own process group', async () => {
    const script = "const { execFileSync } = require('node:child_process'); process.stdout.write(execFileSync('ps', ['-o', 'pgid=', '-p', String(process.pid)]).toString().trim())";

    const { pid, stdout } = await run(['-e', script], { detached: true });

    expect(stdout).toBe(String(pid));
  });
});
