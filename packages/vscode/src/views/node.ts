import type { BranchType } from '@codibre/gitflow-toolkit-client';

/** What worktree commands need from a Worktrees view node. */
export interface WorktreeNodeData {
  path: string;
  branch: string | null;
  branchType: BranchType;
  /** Key of the WorktreeGroup (the shared git directory). */
  groupKey: string;
  main: boolean;
  prunable: boolean;
}

/** A tree item as plain data; the vscode adapter turns it into a TreeItem. */
export interface TreeNode {
  id: string;
  label: string;
  description?: string | undefined;
  tooltip?: string | undefined;
  /** Codicon name. */
  icon?: string | undefined;
  /** Renders the item as unavailable (dimmed icon). */
  dimmed?: boolean | undefined;
  /** Repository the node belongs to; passed to commands run from it. */
  repoRoot?: string | undefined;
  contextValue?: string | undefined;
  command?: { id: string; title: string; arguments: unknown[] } | undefined;
  children?: TreeNode[] | undefined;
  /** Shown collapsed (children still given). */
  collapsed?: boolean | undefined;
  /** A repository whose status loads when the node is expanded. */
  lazyRoot?: string | undefined;
  /** Set on Worktrees view items. */
  worktree?: WorktreeNodeData | undefined;
}

export const REPOSITORY_CONTEXT = 'gitflow.repository';
export const CONTAINER_CONTEXT = 'gitflow.container';
/** A worktree that can be opened and removed. */
export const WORKTREE_CONTEXT = 'gitflow.worktree';
/** A worktree that can be opened but is not offered for removal. */
export const PROTECTED_WORKTREE_CONTEXT = 'gitflow.worktree.protected';
/** A registered worktree whose directory is missing. */
export const PRUNABLE_WORKTREE_CONTEXT = 'gitflow.worktree.prunable';
