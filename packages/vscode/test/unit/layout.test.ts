import { GitflowCommandError, type WorktreeInfo, type WorktreeListResult } from '@codibre/gitflow-toolkit-client';
import { describe, expect, it, vi } from 'vitest';
import { probeFolder } from '../../src/layout';
import type { GitflowApi } from '../../src/ports';
import { status } from './fixtures';

export function worktree(fields: Partial<WorktreeInfo> = {}): WorktreeInfo {
  return {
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
    ...fields,
  };
}

export const CONTAINER_LIST: WorktreeListResult = {
  layout: { kind: 'container', commonDir: '/c/.bare', worktreeRoot: '/c', worktreeCount: 2, containerDir: '/c' },
  worktrees: [worktree(), worktree({ path: '/c/feat/x', branch: 'feat/x', branchType: 'feat' })],
};

function notWorkTree(): GitflowCommandError {
  return new GitflowCommandError({
    command: 'status',
    exitCode: 1,
    message: 'not inside a git work tree',
    result: {},
    warnings: [],
    stderr: 'gitflow: error: not inside a git work tree',
  });
}

function api(fields: Partial<GitflowApi>): Pick<GitflowApi, 'status' | 'worktreeList'> {
  return {
    status: vi.fn<GitflowApi['status']>(() => Promise.resolve(status())),
    worktreeList: vi.fn<GitflowApi['worktreeList']>(() => Promise.resolve(CONTAINER_LIST)),
    ...fields,
  };
}

describe('probeFolder', () => {
  it('classifies a clone with one worktree as a repository and lists nothing', async () => {
    const gitflow = api({
      status: () => Promise.resolve(status({ layout: { kind: 'clone', commonDir: '/work/app/.git', worktreeRoot: '/work/app.worktrees', worktreeCount: 1 } })),
    });

    const probe = await probeFolder(gitflow, '/work/app');

    expect(probe).toMatchObject({ kind: 'repository', root: '/work/app' });
    expect(probe?.group).toBeUndefined();
    expect(gitflow.worktreeList).not.toHaveBeenCalled();
  });

  it('classifies a status without layout (older CLI) as a repository', async () => {
    const probe = await probeFolder(api({}), '/work/app');

    expect(probe).toMatchObject({ kind: 'repository', root: '/work/app' });
  });

  it.each([
    ['a container worktree', { kind: 'container' as const, commonDir: '/c/.bare', worktreeRoot: '/c', worktreeCount: 1, containerDir: '/c' }],
    ['a clone with several worktrees', { kind: 'clone' as const, commonDir: '/work/app/.git', worktreeRoot: '/work/app.worktrees', worktreeCount: 2 }],
  ])('classifies %s as a worktree with its siblings', async (_label, layout) => {
    const gitflow = api({ status: () => Promise.resolve(status({ repoRoot: '/c/develop', layout })) });

    const probe = await probeFolder(gitflow, '/c/develop');

    expect(probe).toMatchObject({ kind: 'worktree', root: '/c/develop', group: CONTAINER_LIST });
  });

  it('classifies a container directory from the worktree list', async () => {
    const gitflow = api({ status: () => Promise.reject(notWorkTree()) });

    const probe = await probeFolder(gitflow, '/c');

    expect(probe).toEqual({ kind: 'container', group: CONTAINER_LIST });
  });

  it('ignores a folder that is neither a work tree nor a container', async () => {
    const gitflow = api({ status: () => Promise.reject(notWorkTree()), worktreeList: () => Promise.reject(notWorkTree()) });

    await expect(probeFolder(gitflow, '/tmp')).resolves.toBeUndefined();
  });

  it('rethrows other status failures (setup errors)', async () => {
    const failure = new Error('bash not found');
    const gitflow = api({ status: () => Promise.reject(failure) });

    await expect(probeFolder(gitflow, '/work/app')).rejects.toBe(failure);
  });
});
