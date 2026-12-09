import type { WorktreeInfo, WorktreeLayout } from '@codibre/gitflow-toolkit-client';
import { Emitter } from './events';
import type { FolderKind } from './layout';
import { baseName, findOwner, normalizePath, samePath } from './paths';

export interface Repository {
  /** `repoRoot` reported by `gitflow status`, or a worktree path. */
  root: string;
  name: string;
  /** Workspace folders inside this repository (or the container holding it). */
  folders: string[];
  /** Absent for probes that report only a root. */
  kind?: FolderKind;
  /** The worktree group (shared git directory) the repository belongs to. */
  groupKey?: string;
  /** The container directory, when the repository came from a container folder. */
  container?: string;
  /** Known only from a container: its status loads when needed. */
  lazy?: boolean;
}

/** The worktrees sharing one git directory. */
export interface WorktreeGroup {
  key: string;
  /** The repository name: the container directory, or the clone. */
  name: string;
  commonDir: string;
  layout: WorktreeLayout;
  worktrees: WorktreeInfo[];
  /** Workspace folders that belong to this group. */
  folders: string[];
}

/** What a probe reports for a folder (see layout.ts). */
export interface ProbeResult {
  kind: FolderKind;
  root?: string;
  group?: { layout: WorktreeLayout; worktrees: WorktreeInfo[] };
}

/**
 * Workspace folders mapped to distinct repositories and worktree groups.
 * `probe` returns the repository root of a folder (or a ProbeResult), or
 * undefined when the folder is in no repository.
 */
export class RepositoryRegistry {
  private repositories: Repository[] = [];
  private worktreeGroups: WorktreeGroup[] = [];
  private generation = 0;
  private readonly changed = new Emitter<void>();

  readonly onDidChange = this.changed.event;

  constructor(
    private readonly probe: (folder: string) => Promise<string | ProbeResult | undefined>,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  /** Probes every folder; only the latest of concurrent updates is kept. */
  async update(folders: readonly string[]): Promise<readonly Repository[]> {
    const generation = ++this.generation;
    const results = await Promise.all(folders.map((folder) => this.probe(folder).catch(() => undefined)));
    if (generation !== this.generation) {
      return this.repositories;
    }
    const byRoot = new Map<string, Repository>();
    const groups = new Map<string, WorktreeGroup>();
    folders.forEach((folder, index) => {
      const result = results[index];
      if (result === undefined) {
        return;
      }
      if (typeof result === 'string') {
        this.add(byRoot, { root: result, name: baseName(result), folders: [folder] });
        return;
      }
      const group = result.group === undefined ? undefined : this.addGroup(groups, result.group, folder);
      if (result.root !== undefined) {
        this.add(byRoot, {
          root: result.root,
          name: group === undefined ? baseName(result.root) : worktreeName(group.name, result.root, result.group?.worktrees),
          folders: [folder],
          kind: result.kind,
          ...(group === undefined ? {} : { groupKey: group.key }),
          ...(result.kind === 'worktree' ? { lazy: false } : {}),
        });
      }
      if (result.kind === 'container' && group !== undefined) {
        for (const worktree of group.worktrees) {
          if (!worktree.prunable) {
            this.add(byRoot, {
              root: worktree.path,
              name: worktreeName(group.name, worktree.path, group.worktrees),
              folders: [folder],
              kind: 'worktree',
              groupKey: group.key,
              container: folder,
              lazy: true,
            });
          }
        }
      }
    });
    this.repositories = [...byRoot.values()];
    this.worktreeGroups = [...groups.values()];
    this.changed.fire();
    return this.repositories;
  }

  list(): readonly Repository[] {
    return this.repositories;
  }

  groups(): readonly WorktreeGroup[] {
    return this.worktreeGroups;
  }

  group(key: string | undefined): WorktreeGroup | undefined {
    return key === undefined ? undefined : this.worktreeGroups.find((group) => group.key === key);
  }

  find(root: string): Repository | undefined {
    return this.repositories.find((repository) => samePath(repository.root, root, this.platform));
  }

  /** The repository containing `path` (e.g. the active editor's file). */
  ownerOf(path: string): Repository | undefined {
    return findOwner(this.repositories, path, this.platform);
  }

  private add(byRoot: Map<string, Repository>, repository: Repository): void {
    const key = normalizePath(repository.root, this.platform);
    const existing = byRoot.get(key);
    if (existing === undefined) {
      byRoot.set(key, repository);
      return;
    }
    existing.folders.push(...repository.folders);
    // A worktree opened as a folder is watched like any repository.
    if (existing.lazy === true && repository.lazy !== true) {
      existing.lazy = false;
      delete existing.container;
    }
  }

  private addGroup(groups: Map<string, WorktreeGroup>, found: NonNullable<ProbeResult['group']>, folder: string): WorktreeGroup {
    const key = normalizePath(found.layout.commonDir, this.platform);
    const existing = groups.get(key);
    if (existing !== undefined) {
      existing.folders.push(folder);
      return existing;
    }
    const group: WorktreeGroup = {
      key,
      name: baseName(found.layout.containerDir ?? parentDir(found.layout.commonDir)),
      commonDir: found.layout.commonDir,
      layout: found.layout,
      worktrees: found.worktrees,
      folders: [folder],
    };
    groups.set(key, group);
    return group;
  }
}

/** "<repository>: <branch>", or the directory name for a detached worktree. */
function worktreeName(groupName: string, root: string, worktrees: readonly WorktreeInfo[] | undefined): string {
  const branch = worktrees?.find((worktree) => worktree.path === root)?.branch;
  return `${groupName}: ${branch ?? baseName(root)}`;
}

function parentDir(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return index <= 0 ? trimmed : trimmed.slice(0, index);
}
