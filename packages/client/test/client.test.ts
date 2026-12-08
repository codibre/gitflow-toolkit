import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type CommandEvent, GitflowClient, type GitflowClientOptions } from '../src/client.js';
import { CliNotFoundError, CliProtocolError, CliVersionError, GitflowCommandError } from '../src/errors.js';
import type { StartRequest } from '../src/types.js';
import { BASH, envelope, FAKE_CLI, readLog, tempDir } from './fake.js';

interface Fixture {
  client: GitflowClient;
  log: string;
  cwd: string;
}

function fixture(stdout: Record<string, unknown>, options: Partial<GitflowClientOptions> = {}, env: Record<string, string> = {}): Fixture {
  const dir = tempDir();
  const log = path.join(dir, 'log');
  const client = new GitflowClient({
    cliPath: FAKE_CLI,
    bashPath: BASH,
    env: { ...process.env, FAKE_GITFLOW_LOG: log, FAKE_GITFLOW_STDOUT: envelope(stdout), ...env },
    ...options,
  });
  return { client, log, cwd: dir };
}

/** argv of every command run (the --version check excluded). */
function commandRuns(log: string): string[][] {
  return readLog(log)
    .map((run) => run.args)
    .filter((args) => args[0] !== '--version');
}

describe('GitflowClient', () => {
  it('runs status and returns its result', async () => {
    const { client, log, cwd } = fixture({ command: 'status', result: { branch: 'develop', branchType: 'develop' } });

    const status = await client.status(cwd);

    expect(status).toEqual({ branch: 'develop', branchType: 'develop' });
    expect(commandRuns(log)).toEqual([['status', '--json']]);
  });

  it('passes --fetch to status', async () => {
    const { client, log, cwd } = fixture({ command: 'status' });

    await client.status(cwd, { fetch: true });

    expect(commandRuns(log)).toEqual([['status', '--fetch', '--json']]);
  });

  it.each<[StartRequest, string[]]>([
    [{ type: 'feat', name: '1234-login' }, ['start', 'feat', '1234-login', '--json']],
    [{ type: 'docs', name: 'Not Validated Here' }, ['start', 'docs', 'Not Validated Here', '--json']],
    [{ type: 'release' }, ['start', 'release', '--json']],
    [{ type: 'release', bump: 'minor' }, ['start', 'release', '--json']],
    [{ type: 'release', bump: 'major' }, ['start', 'release', '--major', '--json']],
    [{ type: 'release', version: '2.1.0' }, ['start', 'release', '--version', '2.1.0', '--json']],
    [{ type: 'hotfix' }, ['start', 'hotfix', '--json']],
  ])('maps start %j to its arguments', async (request, argv) => {
    const { client, log, cwd } = fixture({ command: 'start', result: { branch: 'x' } });

    await client.start(cwd, request);

    expect(commandRuns(log)).toEqual([argv]);
  });

  it.each<[string, unknown]>([
    ['release with both bump and version', { type: 'release', bump: 'major', version: '2.0.0' }],
    ['a work branch without a name', { type: 'feat', name: '' }],
    ['an unknown type', { type: 'spike', name: 'x' }],
  ])('rejects %s before spawning', async (_label, request) => {
    const { client, log, cwd } = fixture({ command: 'start' });

    await expect(client.start(cwd, request as StartRequest)).rejects.toBeInstanceOf(TypeError);
    expect(existsSync(log)).toBe(false);
  });

  it.each(['finish', 'sync', 'tag'] as const)('runs %s', async (command) => {
    const { client, log, cwd } = fixture({ command, result: { base: 'develop' } });

    await expect(client[command](cwd)).resolves.toEqual({ base: 'develop' });
    expect(commandRuns(log)).toEqual([[command, '--json']]);
  });

  it('checks the CLI version once across commands', async () => {
    const { client, log, cwd } = fixture({ command: 'status' });

    await client.status(cwd);
    await client.status(cwd);

    expect(readLog(log).filter((run) => run.args[0] === '--version')).toHaveLength(1);
  });

  it('refuses a CLI older than the minimum without running the command', async () => {
    const { client, log, cwd } = fixture({ command: 'status' }, { minCliVersion: '0.4.0' }, { FAKE_GITFLOW_VERSION: '0.3.0' });

    await expect(client.status(cwd)).rejects.toBeInstanceOf(CliVersionError);
    expect(commandRuns(log)).toEqual([]);
  });

  it('resolves the CLI, bash and version', async () => {
    const { client } = fixture({ command: 'status' });

    await expect(client.resolve()).resolves.toEqual({
      cli: FAKE_CLI,
      bash: expect.stringMatching(/bash(\.exe)?$/i) as string,
      version: '9.9.9',
    });
  });

  it('throws CliNotFoundError when no CLI is found', async () => {
    const client = new GitflowClient({ cliPath: '/missing/gitflow', env: { PATH: '' } });

    await expect(client.status(tempDir())).rejects.toBeInstanceOf(CliNotFoundError);
  });

  it('surfaces command failures as GitflowCommandError', async () => {
    const { client, cwd } = fixture({ command: 'finish', ok: false, exitCode: 1, error: { message: 'dirty tree' } }, {}, { FAKE_GITFLOW_EXIT: '1' });

    await expect(client.finish(cwd)).rejects.toBeInstanceOf(GitflowCommandError);
  });
});

describe('GitflowClient onCommand', () => {
  it('reports a successful run with its argv, cwd, duration, stderr and warnings', async () => {
    const events: CommandEvent[] = [];
    const { client, cwd } = fixture(
      { command: 'start', result: { branch: 'feat/x' }, warnings: ['heads up'] },
      { onCommand: (event) => events.push(event) },
      { FAKE_GITFLOW_STDERR: 'Switched to a new branch' },
    );

    await client.start(cwd, { type: 'feat', name: 'x' });

    expect(events).toEqual([
      {
        command: 'start',
        args: ['start', 'feat', 'x', '--json'],
        cwd,
        durationMs: expect.any(Number) as number,
        exitCode: 0,
        signal: null,
        stderr: 'Switched to a new branch\n',
        warnings: ['heads up'],
        error: undefined,
      },
    ]);
  });

  it('reports a failed command with its exit code, stderr and error', async () => {
    const events: CommandEvent[] = [];
    const { client, cwd } = fixture(
      { command: 'finish', ok: false, exitCode: 1, error: { message: 'dirty tree' } },
      { onCommand: (event) => events.push(event) },
      { FAKE_GITFLOW_EXIT: '1', FAKE_GITFLOW_STDERR: 'gitflow: error: dirty tree' },
    );

    await expect(client.finish(cwd)).rejects.toBeInstanceOf(GitflowCommandError);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ command: 'finish', exitCode: 1, stderr: 'gitflow: error: dirty tree\n' });
    expect(events[0]?.error).toBeInstanceOf(GitflowCommandError);
  });

  it('reports a protocol error with the process exit code', async () => {
    const events: CommandEvent[] = [];
    const { client, cwd } = fixture({ command: 'status' }, { onCommand: (event) => events.push(event) });
    const broken = new GitflowClient({
      cliPath: FAKE_CLI,
      bashPath: BASH,
      env: { ...process.env, FAKE_GITFLOW_STDOUT: 'not json', FAKE_GITFLOW_STDERR: 'boom' },
      onCommand: (event) => events.push(event),
    });

    await client.status(cwd);
    await expect(broken.status(cwd)).rejects.toBeInstanceOf(CliProtocolError);

    expect(events[1]).toMatchObject({ command: 'status', exitCode: 0, stderr: 'boom\n', warnings: [] });
    expect(events[1]?.error).toBeInstanceOf(CliProtocolError);
  });

  it('keeps the command result when the observer throws', async () => {
    const { client, cwd } = fixture(
      { command: 'status', result: { branch: 'develop' } },
      {
        onCommand: () => {
          throw new Error('observer failed');
        },
      },
    );

    await expect(client.status(cwd)).resolves.toEqual({ branch: 'develop' });
  });

  it('does not report the version check', async () => {
    const events: CommandEvent[] = [];
    const { client } = fixture({ command: 'status' }, { onCommand: (event) => events.push(event) });

    await client.resolve();

    expect(events).toEqual([]);
  });
});
