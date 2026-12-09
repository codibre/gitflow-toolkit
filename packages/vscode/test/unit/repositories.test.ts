import { describe, expect, it, vi } from 'vitest';
import { RepositoryRegistry } from '../../src/repositories';

function registry(roots: Record<string, string | undefined>): RepositoryRegistry {
  return new RepositoryRegistry((folder) => Promise.resolve(roots[folder]), 'linux');
}

describe('RepositoryRegistry', () => {
  it('collapses folders of the same repository into one entry', async () => {
    const repos = registry({ '/work/app': '/work/app', '/work/app/docs': '/work/app', '/work/lib': '/work/lib' });

    await repos.update(['/work/app', '/work/app/docs', '/work/lib']);

    expect(repos.list()).toEqual([
      { root: '/work/app', name: 'app', folders: ['/work/app', '/work/app/docs'] },
      { root: '/work/lib', name: 'lib', folders: ['/work/lib'] },
    ]);
  });

  it('ignores folders outside any repository and folders whose probe fails', async () => {
    const repos = new RepositoryRegistry(
      (folder) => (folder === '/broken' ? Promise.reject(new Error('boom')) : Promise.resolve(folder === '/work/app' ? '/work/app' : undefined)),
      'linux',
    );

    await repos.update(['/tmp/notes', '/work/app', '/broken']);

    expect(repos.list().map((repo) => repo.root)).toEqual(['/work/app']);
  });

  it('follows folders being added and removed', async () => {
    const repos = registry({ '/a': '/a', '/b': '/b' });
    const changes = vi.fn();
    repos.onDidChange(changes);

    await repos.update(['/a']);
    await repos.update(['/a', '/b']);
    await repos.update(['/b']);

    expect(repos.list().map((repo) => repo.root)).toEqual(['/b']);
    expect(changes).toHaveBeenCalledTimes(3);
  });

  it('keeps only the result of the latest update', async () => {
    let releaseSlow: (root: string) => void = () => undefined;
    const repos = new RepositoryRegistry(
      (folder) =>
        folder === '/slow'
          ? new Promise<string>((resolve) => {
              releaseSlow = resolve;
            })
          : Promise.resolve(folder),
      'linux',
    );

    const stale = repos.update(['/slow']);
    await repos.update(['/fast']);
    releaseSlow('/slow');
    await stale;

    expect(repos.list().map((repo) => repo.root)).toEqual(['/fast']);
  });

  it('finds a repository by root and the owner of a path', async () => {
    const repos = registry({ '/work/app': '/work/app' });
    await repos.update(['/work/app']);

    expect(repos.find('/work/app/')?.name).toBe('app');
    expect(repos.ownerOf('/work/app/src/index.ts')?.root).toBe('/work/app');
    expect(repos.ownerOf('/work/other.ts')).toBeUndefined();
  });
});

describe('RepositoryRegistry with worktrees', () => {
  const group = {
    commonDir: '/c/.bare',
    layout: { kind: 'container' as const, commonDir: '/c/.bare', worktreeRoot: '/c', worktreeCount: 3, containerDir: '/c' },
    worktrees: [
      { path: '/c/develop', branch: 'develop', branchType: 'develop' as const, head: 'a', main: false, current: false, detached: false, locked: false as const, prunable: false, dirty: false },
      { path: '/c/feat/x', branch: 'feat/x', branchType: 'feat' as const, head: 'b', main: false, current: false, detached: false, locked: false as const, prunable: false, dirty: true },
      { path: '/c/feat/gone', branch: 'feat/gone', branchType: 'feat' as const, head: 'c', main: false, current: false, detached: false, locked: false as const, prunable: true, dirty: null },
    ],
  };

  it('turns a container folder into lazy worktree repositories, without prunable ones', async () => {
    const repos = new RepositoryRegistry(() => Promise.resolve({ kind: 'container' as const, group }), 'linux');

    await repos.update(['/c']);

    expect(repos.list()).toEqual([
      { root: '/c/develop', name: 'c: develop', folders: ['/c'], kind: 'worktree', groupKey: '/c/.bare', container: '/c', lazy: true },
      { root: '/c/feat/x', name: 'c: feat/x', folders: ['/c'], kind: 'worktree', groupKey: '/c/.bare', container: '/c', lazy: true },
    ]);
    expect(repos.groups()).toEqual([{ key: '/c/.bare', name: 'c', commonDir: '/c/.bare', layout: group.layout, worktrees: group.worktrees, folders: ['/c'] }]);
  });

  it('merges a container and one of its worktrees opened as folders', async () => {
    const repos = new RepositoryRegistry(
      (folder) =>
        Promise.resolve(folder === '/c' ? { kind: 'container' as const, group } : { kind: 'worktree' as const, root: '/c/feat/x', group }),
      'linux',
    );

    await repos.update(['/c', '/c/feat/x']);

    expect(repos.find('/c/feat/x')).toMatchObject({ lazy: false, folders: ['/c', '/c/feat/x'], kind: 'worktree' });
    expect(repos.groups()).toHaveLength(1);
    expect(repos.groups()[0]?.folders).toEqual(['/c', '/c/feat/x']);
  });

  it('keeps plain repositories outside any group', async () => {
    const repos = new RepositoryRegistry(() => Promise.resolve({ kind: 'repository' as const, root: '/work/app' }), 'linux');

    await repos.update(['/work/app']);

    expect(repos.list()).toEqual([{ root: '/work/app', name: 'app', folders: ['/work/app'], kind: 'repository' }]);
    expect(repos.groups()).toEqual([]);
  });
});
