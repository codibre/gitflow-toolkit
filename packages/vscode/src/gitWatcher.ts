import type { StatusResult } from '@codibre/gitflow-toolkit-client';
import type { Disposable } from './events';
import { editorPath, samePath } from './paths';

/** The parts of the built-in Git extension API (vscode.git, API v1) used here. */
export interface GitRepositoryLike {
  rootUri: { fsPath: string };
  state: { onDidChange(listener: () => void): Disposable };
}

export interface GitApiLike {
  repositories: readonly GitRepositoryLike[];
  onDidOpenRepository(listener: (repository: GitRepositoryLike) => void): Disposable;
}

/** A file watcher to create: `glob` relative to `base`. */
export interface WatchTarget {
  base: string;
  glob: string;
}

/**
 * Files whose change means the gitflow status may have changed. In a
 * linked worktree HEAD and index live in `gitDir`, refs in `gitCommonDir`.
 */
export function watchTargets(status: Pick<StatusResult, 'gitDir' | 'gitCommonDir'>, platform: NodeJS.Platform = process.platform): WatchTarget[] {
  const perWorktree = 'HEAD,index,MERGE_HEAD,CHERRY_PICK_HEAD,REVERT_HEAD,BISECT_LOG,rebase-merge,rebase-apply';
  const shared = 'FETCH_HEAD,packed-refs,refs/**';
  if (samePath(status.gitDir, status.gitCommonDir, platform)) {
    return [{ base: status.gitDir, glob: `{${perWorktree},${shared}}` }];
  }
  return [
    { base: status.gitDir, glob: `{${perWorktree}}` },
    { base: status.gitCommonDir, glob: `{${shared}}` },
  ];
}

export interface GitWatcherOptions {
  /** The built-in Git API, or undefined when it is disabled or missing. */
  git: GitApiLike | undefined;
  /** Repositories to watch, with their last status (for the fallback). */
  repositories: () => readonly { root: string; status: Pick<StatusResult, 'gitDir' | 'gitCommonDir'> | undefined }[];
  /** Creates a file watcher calling `onChange` on create, change and delete. */
  watch: (target: WatchTarget, onChange: () => void) => Disposable;
  /** Called with the repository root to refresh; the store debounces. */
  onChange: (root: string) => void;
  platform?: NodeJS.Platform | undefined;
}

/**
 * Turns git state changes into refreshes. Prefers the built-in Git API's
 * change events (a refresh signal only); without it, watches the files
 * under `gitDir`/`gitCommonDir`. Call `update` when the repositories or
 * their status change.
 */
export class GitWatcher implements Disposable {
  private readonly gitSubscriptions = new Map<GitRepositoryLike, Disposable>();
  private readonly fileWatchers = new Map<string, Disposable>();
  private readonly openSubscription: Disposable | undefined;
  private readonly platform: NodeJS.Platform;

  constructor(private readonly options: GitWatcherOptions) {
    this.platform = options.platform ?? process.platform;
    this.openSubscription = options.git?.onDidOpenRepository((repository) => this.subscribe(repository));
    this.update();
  }

  update(): void {
    const { git } = this.options;
    if (git !== undefined) {
      for (const repository of git.repositories) {
        this.subscribe(repository);
      }
      return;
    }
    const wanted = new Map<string, { root: string; target: WatchTarget }>();
    for (const repository of this.options.repositories()) {
      if (repository.status !== undefined) {
        for (const target of watchTargets(repository.status, this.platform)) {
          wanted.set(`${repository.root}\0${target.base}\0${target.glob}`, { root: repository.root, target });
        }
      }
    }
    for (const [key, watcher] of this.fileWatchers) {
      if (!wanted.has(key)) {
        watcher.dispose();
        this.fileWatchers.delete(key);
      }
    }
    for (const [key, { root, target }] of wanted) {
      if (!this.fileWatchers.has(key)) {
        this.fileWatchers.set(key, this.options.watch(target, () => this.options.onChange(root)));
      }
    }
  }

  dispose(): void {
    this.openSubscription?.dispose();
    for (const subscription of this.gitSubscriptions.values()) {
      subscription.dispose();
    }
    this.gitSubscriptions.clear();
    for (const watcher of this.fileWatchers.values()) {
      watcher.dispose();
    }
    this.fileWatchers.clear();
  }

  private subscribe(repository: GitRepositoryLike): void {
    if (this.gitSubscriptions.has(repository)) {
      return;
    }
    this.gitSubscriptions.set(
      repository,
      repository.state.onDidChange(() => {
        const root = this.options
          .repositories()
          .find((known) => samePath(known.root, editorPath(repository.rootUri.fsPath, this.platform), this.platform))?.root;
        if (root !== undefined) {
          this.options.onChange(root);
        }
      }),
    );
  }
}
