import { isOpen, nodeData } from '../commands/worktree';
import type { WorktreeGroup } from '../repositories';
import { PROTECTED_WORKTREE_CONTEXT, PRUNABLE_WORKTREE_CONTEXT, type TreeNode, WORKTREE_CONTEXT } from './node';

/**
 * The "Worktrees" view: the worktrees of each repository that uses them,
 * grouped by repository when there are several.
 */
export function worktreesTree(groups: readonly WorktreeGroup[], openFolders: readonly string[], platform: NodeJS.Platform = process.platform): TreeNode[] {
  const nodes = groups.map((group) => ({
    id: `worktrees:${group.key}`,
    label: group.name,
    description: group.layout.kind,
    tooltip: group.layout.containerDir ?? group.commonDir,
    icon: 'repo',
    children: group.worktrees.map((worktree) => {
      const data = nodeData(worktree, group);
      const open = isOpen(worktree.path, openFolders, platform);
      const flags = [
        open ? 'open' : undefined,
        worktree.main ? 'main worktree' : undefined,
        worktree.dirty === true ? 'dirty' : undefined,
        worktree.detached ? 'detached' : undefined,
        worktree.locked === false ? undefined : 'locked',
        worktree.prunable ? 'prunable' : undefined,
      ].filter((flag): flag is string => flag !== undefined);
      const protectedWorktree = open || worktree.main || worktree.branchType === 'main' || worktree.branchType === 'develop';
      const tooltip = [
        worktree.path,
        worktree.locked === false || worktree.locked === '' ? undefined : `Locked: ${worktree.locked}`,
        worktree.prunable ? "The directory is missing: run 'git worktree prune'." : undefined,
      ].filter((line): line is string => line !== undefined);
      return {
        id: `worktree:${worktree.path}`,
        label: worktree.branch ?? '(detached)',
        description: flags.join(', ') || undefined,
        tooltip: tooltip.join('\n'),
        icon: worktree.prunable ? 'warning' : open ? 'folder-opened' : worktree.detached ? 'debug-disconnect' : 'git-branch',
        repoRoot: worktree.path,
        contextValue: worktree.prunable ? PRUNABLE_WORKTREE_CONTEXT : protectedWorktree ? PROTECTED_WORKTREE_CONTEXT : WORKTREE_CONTEXT,
        worktree: data,
      };
    }),
  }));
  if (nodes.length === 1) {
    return nodes[0]?.children ?? [];
  }
  return nodes;
}
