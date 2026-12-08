import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Emitter } from '../../src/events';
import { GitWatcher, type GitRepositoryLike, watchTargets, type WatchTarget } from '../../src/gitWatcher';
import { StatusStore } from '../../src/statusStore';
import { status } from './fixtures';

function gitRepository(root: string): GitRepositoryLike & { changed: Emitter<void> } {
  const changed = new Emitter<void>();
  return { rootUri: { fsPath: root }, state: { onDidChange: (listener) => changed.event(listener) }, changed };
}

describe('watchTargets', () => {
  it('watches one git directory for a plain clone', () => {
    expect(watchTargets({ gitDir: '/work/app/.git', gitCommonDir: '/work/app/.git' }, 'linux')).toEqual([
      {
        base: '/work/app/.git',
        glob: '{HEAD,index,MERGE_HEAD,CHERRY_PICK_HEAD,REVERT_HEAD,BISECT_LOG,rebase-merge,rebase-apply,FETCH_HEAD,packed-refs,refs/**}',
      },
    ]);
  });

  it('splits per-worktree and shared files in a linked worktree', () => {
    expect(watchTargets({ gitDir: '/work/app/.bare/worktrees/feat', gitCommonDir: '/work/app/.bare' }, 'linux')).toEqual([
      { base: '/work/app/.bare/worktrees/feat', glob: '{HEAD,index,MERGE_HEAD,CHERRY_PICK_HEAD,REVERT_HEAD,BISECT_LOG,rebase-merge,rebase-apply}' },
      { base: '/work/app/.bare', glob: '{FETCH_HEAD,packed-refs,refs/**}' },
    ]);
  });
});

describe('GitWatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('refreshes once after a burst of Git API state changes', async () => {
    const load = vi.fn(() => Promise.resolve(status()));
    const store = new StatusStore(load, { delayMs: 300 });
    store.set('/work/app', status());
    const repository = gitRepository('/work/app');
    const watcher = new GitWatcher({
      git: { repositories: [repository], onDidOpenRepository: () => ({ dispose: () => undefined }) },
      repositories: () => [{ root: '/work/app', status: status() }],
      watch: () => {
        throw new Error('no file watchers with the Git API');
      },
      onChange: (root) => store.refresh(root),
      platform: 'linux',
    });

    for (let i = 0; i < 4; i++) {
      repository.changed.fire();
    }
    await vi.advanceTimersByTimeAsync(300);

    expect(load).toHaveBeenCalledTimes(1);
    watcher.dispose();
  });

  it('subscribes to repositories the Git API opens later and ignores unknown ones', () => {
    const opened = new Emitter<GitRepositoryLike>();
    const onChange = vi.fn();
    new GitWatcher({
      git: { repositories: [], onDidOpenRepository: (listener) => opened.event(listener) },
      repositories: () => [{ root: '/work/app', status: undefined }],
      watch: () => ({ dispose: () => undefined }),
      onChange,
      platform: 'linux',
    });
    const app = gitRepository('/work/app');
    const other = gitRepository('/elsewhere');

    opened.fire(app);
    opened.fire(other);
    app.changed.fire();
    other.changed.fire();

    expect(onChange.mock.calls).toEqual([['/work/app']]);
  });

  it('falls back to file watchers built from gitDir and gitCommonDir', () => {
    const watched: WatchTarget[] = [];
    const triggers: (() => void)[] = [];
    const onChange = vi.fn();
    new GitWatcher({
      git: undefined,
      repositories: () => [
        { root: '/work/app', status: { gitDir: '/work/app/.bare/worktrees/feat', gitCommonDir: '/work/app/.bare' } },
        { root: '/work/lib', status: undefined },
      ],
      watch: (target, trigger) => {
        watched.push(target);
        triggers.push(trigger);
        return { dispose: () => undefined };
      },
      onChange,
      platform: 'linux',
    });

    triggers.forEach((trigger) => trigger());

    expect(watched.map((target) => target.base)).toEqual(['/work/app/.bare/worktrees/feat', '/work/app/.bare']);
    expect(onChange.mock.calls).toEqual([['/work/app'], ['/work/app']]);
  });

  it('keeps existing watchers on update and releases removed ones and all on dispose', () => {
    let repositories = [
      { root: '/a', status: { gitDir: '/a/.git', gitCommonDir: '/a/.git' } },
      { root: '/b', status: { gitDir: '/b/.git', gitCommonDir: '/b/.git' } },
    ];
    const created: string[] = [];
    const disposed: string[] = [];
    const watcher = new GitWatcher({
      git: undefined,
      repositories: () => repositories,
      watch: (target) => {
        created.push(target.base);
        return { dispose: () => disposed.push(target.base) };
      },
      onChange: () => undefined,
      platform: 'linux',
    });

    watcher.update();
    repositories = [repositories[0] ?? { root: '', status: { gitDir: '', gitCommonDir: '' } }];
    watcher.update();
    watcher.dispose();

    expect(created).toEqual(['/a/.git', '/b/.git']);
    expect(disposed).toEqual(['/b/.git', '/a/.git']);
  });

  it('releases the Git API subscriptions on dispose', () => {
    const repository = gitRepository('/work/app');
    const opened = new Emitter<GitRepositoryLike>();
    const onChange = vi.fn();
    const watcher = new GitWatcher({
      git: { repositories: [repository], onDidOpenRepository: (listener) => opened.event(listener) },
      repositories: () => [{ root: '/work/app', status: undefined }],
      watch: () => ({ dispose: () => undefined }),
      onChange,
      platform: 'linux',
    });

    watcher.dispose();
    repository.changed.fire();
    opened.fire(gitRepository('/work/app'));

    expect(onChange).not.toHaveBeenCalled();
  });
});
