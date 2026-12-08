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
