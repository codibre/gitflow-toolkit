import { GitflowCommandError, type StatusResult, type WorktreeLayout, type WorktreeListResult } from '@codibre/gitflow-toolkit-client';
import type { GitflowApi } from './ports';

/**
 * What a workspace folder is: a plain repository (one worktree, not a
 * container), a worktree of a container or of a clone with several
 * worktrees, or a container directory (not a work tree itself).
 */
export type FolderKind = 'repository' | 'worktree' | 'container';

export interface FolderProbe {
  kind: FolderKind;
  /** The worktree root (`repoRoot`); undefined for a container. */
  root?: string;
  /** The worktrees of the repository; worktree and container only. */
  group?: WorktreeListResult;
  /** The status read while probing; absent for a container. */
  status?: StatusResult;
}

/** True when the layout uses worktrees: a container, or a clone with extra worktrees. */
export function isWorktreeLayout(layout: WorktreeLayout | undefined): boolean {
  return layout !== undefined && (layout.kind === 'container' || layout.worktreeCount > 1);
}

/**
 * Classifies a folder with `status`, then `worktree list` when the folder is
 * not a work tree (a container directory). Folders in neither resolve to
 * undefined; other failures (CLI or bash missing) are rethrown.
 */
export async function probeFolder(
  gitflow: Pick<GitflowApi, 'status' | 'worktreeList'>,
  folder: string,
  options: { timeoutMs?: number | undefined } = {},
): Promise<FolderProbe | undefined> {
  let status;
  try {
    status = await gitflow.status(folder, options);
  } catch (error) {
    if (!(error instanceof GitflowCommandError)) {
      throw error;
    }
    try {
      return { kind: 'container', group: await gitflow.worktreeList(folder, options) };
    } catch (listError) {
      if (listError instanceof GitflowCommandError) {
        return undefined;
      }
      throw listError;
    }
  }
  if (!isWorktreeLayout(status.layout)) {
    return { kind: 'repository', root: status.repoRoot, status };
  }
  const group = await gitflow.worktreeList(folder, options).catch(() => undefined);
  return group === undefined ? { kind: 'worktree', root: status.repoRoot, status } : { kind: 'worktree', root: status.repoRoot, group, status };
}
