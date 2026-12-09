import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type CommandEvent, GitflowClient, worktreeAddArguments } from '../src/client.js';
import { CliProtocolError } from '../src/errors.js';
import { canonicalPath } from '../src/paths.js';
import type { WorktreeAddOptions, WorktreeAddRequest } from '../src/types.js';
import { BASH, envelope, FAKE_CLI, readLog, tempDir } from './fake.js';

function fixture(stdout: Record<string, unknown>, events: CommandEvent[] = []) {
  const dir = tempDir();
  const log = path.join(dir, 'log');
  const client = new GitflowClient({
    cliPath: FAKE_CLI,
    bashPath: BASH,
    env: { ...process.env, FAKE_GITFLOW_LOG: log, FAKE_GITFLOW_STDOUT: envelope(stdout) },
    onCommand: (event) => events.push(event),
  });
  const runs = () =>
    readLog(log)
      .map((run) => run.args)
      .filter((args) => args[0] !== '--version');
  return { client, runs, cwd: dir };
}

/** A CLI path as the client returns it: canonical native form on Windows. */
function native(cliPath: string): string {
  return process.platform === 'win32' ? canonicalPath(cliPath, 'win32') : cliPath;
}

const LAYOUT = { kind: 'container', commonDir: '/c/.bare', worktreeRoot: '/c', worktreeCount: 1, containerDir: '/c' };

describe('GitflowClient worktree commands', () => {
  it('lists the worktrees', async () => {
    const result = {
      layout: LAYOUT,
      worktrees: [
        {
          path: '/c/develop',
          branch: 'develop',
          branchType: 'develop',
          head: 'abc',
          main: false,
          current: false,
          detached: false,
          locked: false,
          prunable: false,
          dirty: false,
        },
      ],
    };
    const { client, runs, cwd } = fixture({ command: 'worktree list', result });

    await expect(client.worktreeList(cwd)).resolves.toEqual({
      layout: { ...LAYOUT, commonDir: native('/c/.bare'), worktreeRoot: native('/c'), containerDir: native('/c') },
      worktrees: [{ ...result.worktrees[0], path: native('/c/develop') }],
    });
    expect(runs()).toEqual([['worktree', 'list', '--json']]);
  });

  it('reports worktree commands with their full command name and argv', async () => {
    const events: CommandEvent[] = [];
    const { client, cwd } = fixture({ command: 'worktree list', result: { layout: LAYOUT, worktrees: [] } }, events);

    await client.worktreeList(cwd);

    expect(events[0]).toMatchObject({ command: 'worktree list', args: ['worktree', 'list', '--json'] });
  });

  it('rejects an envelope of another command', async () => {
    const { client, cwd } = fixture({ command: 'worktree add' });

    await expect(client.worktreeList(cwd)).rejects.toBeInstanceOf(CliProtocolError);
  });

  it('adds a worktree and returns its result', async () => {
    const { client, runs, cwd } = fixture({ command: 'worktree add', result: { path: '/c/feat/x', created: true } });

    await expect(client.worktreeAdd(cwd, { type: 'feat', name: 'x' }, { trustHooks: true })).resolves.toEqual({
      path: native('/c/feat/x'),
      created: true,
    });
    expect(runs()).toEqual([['worktree', 'add', 'feat', 'x', '--trust-hooks', '--json']]);
  });

  it('prints a worktree path', async () => {
    const { client, runs, cwd } = fixture({ command: 'worktree path', result: { path: '/c/release/1.5.0', registered: false } });

    await expect(client.worktreePath(cwd, { type: 'release', name: '1.5.0' })).resolves.toEqual({
      path: native('/c/release/1.5.0'),
      registered: false,
    });
    expect(runs()).toEqual([['worktree', 'path', 'release', '1.5.0', '--json']]);
  });

  it.each<[Parameters<GitflowClient['worktreeRemove']>[1], string[]]>([
    [{ type: 'feat', name: 'x' }, ['worktree', 'remove', 'feat', 'x', '--json']],
    [
      { type: 'hotfix', name: '1.4.3', force: true, deleteBranch: true, offline: true },
      ['worktree', 'remove', 'hotfix', '1.4.3', '--force', '--delete-branch', '--offline', '--json'],
    ],
  ])('removes a worktree with %j', async (request, argv) => {
    const { client, runs, cwd } = fixture({ command: 'worktree remove', result: { path: '/c/x', branch: 'feat/x', branchDeleted: false } });

    await expect(client.worktreeRemove(cwd, request)).resolves.toEqual({ path: native('/c/x'), branch: 'feat/x', branchDeleted: false });
    expect(runs()).toEqual([argv]);
  });
});

describe('worktreeAddArguments', () => {
  it.each<[WorktreeAddRequest, WorktreeAddOptions, string[]]>([
    [{ type: 'bugfix', name: '12-crash' }, {}, ['bugfix', '12-crash']],
    [{ type: 'release' }, {}, ['release']],
    [{ type: 'release', bump: 'major' }, {}, ['release', '--major']],
    [{ type: 'release', version: '2.1.0' }, {}, ['release', '--version', '2.1.0']],
    [{ type: 'hotfix' }, {}, ['hotfix']],
    [{ type: 'release', existing: '1.5.0' }, {}, ['release', '1.5.0']],
    [{ type: 'hotfix', existing: '1.4.3' }, {}, ['hotfix', '1.4.3']],
    [{ type: 'feat', name: 'x' }, { bootstrap: false }, ['feat', 'x', '--no-bootstrap']],
    [{ type: 'feat', name: 'x' }, { hooks: false }, ['feat', 'x', '--no-hooks']],
  ])('maps %j %j', (request, options, argv) => {
    expect(worktreeAddArguments(request, options)).toEqual(argv);
  });

  it('refuses a malformed request', () => {
    expect(() => worktreeAddArguments({ type: 'feat' } as WorktreeAddRequest)).toThrow(TypeError);
  });
});
