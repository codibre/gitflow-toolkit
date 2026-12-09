import { GitflowCommandError, type StartType, type WorktreeInfo } from '@codibre/gitflow-toolkit-client';
import { isSameOrInside } from '../paths';
import type { WorktreeGroup } from '../repositories';
import type { WorktreeNodeData } from '../views/node';
import { type CommandContext, ensureIdle, groupLockKey, pickRepository, reportFailure } from './context';
import { ALL_TYPES, askRequest } from './start';
import { runWorktreeAdd } from './worktreeAdd';

const BRANCH_PATTERN = /^(feat|bugfix|chore|docs|release|hotfix)\/(.+)$/;

/** gitflow.worktree.add: a worktree for any branch type, in any repository kind. */
export function addWorktree(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const repository = await pickRepository(context, target);
    if (repository === undefined || !(await ensureIdle(context, repository, groupLockKey(repository)))) {
      return;
    }
    const type = await context.prompter.pick(ALL_TYPES, { title: 'Gitflow: new worktree', placeholder: 'Branch type' });
    if (type === undefined) {
      return;
    }
    const asked = await askRequest(context, repository, type);
    if (asked !== undefined) {
      await runWorktreeAdd(context, repository, asked.request, `Gitflow: creating a worktree for ${asked.label}`);
    }
  };
}

/** gitflow.worktree.open: the worktree in a new window. */
export function openWorktree(context: CommandContext) {
  return withWorktree(context, 'Open in a new window', (worktree) => context.workspace.openInNewWindow(worktree.path));
}

/** gitflow.worktree.addToWorkspace */
export function addWorktreeToWorkspace(context: CommandContext) {
  return withWorktree(context, 'Add to the workspace', (worktree) => context.workspace.addToWorkspace(worktree.path));
}

/** gitflow.worktree.reveal: the worktree in the file manager. */
export function revealWorktree(context: CommandContext) {
  return withWorktree(context, 'Reveal', (worktree) => context.workspace.reveal(worktree.path));
}

/**
 * gitflow.worktree.remove: asks whether to delete the local branch too, then
 * runs `worktree remove`. When the CLI refuses (local changes, commits not
 * integrated), offers "Remove Anyway" behind a second modal (--force).
 */
export function removeWorktree(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const worktree = worktreeTarget(target) ?? (await pickWorktree(context, 'Remove a worktree', (data) => removalBlocker(data, context) === undefined));
    if (worktree === undefined) {
      return;
    }
    const blocker = removalBlocker(worktree, context);
    if (blocker !== undefined) {
      await context.notifier.warn(`Gitflow: ${worktree.path} cannot be removed: ${blocker}.`);
      return;
    }
    const match = BRANCH_PATTERN.exec(worktree.branch ?? '');
    const group = context.registry.group(worktree.groupKey);
    if (match === null || group === undefined) {
      await context.notifier.warn(`Gitflow: ${worktree.path} is not on a gitflow branch; remove it with 'git worktree remove'.`);
      return;
    }
    const [, type, name] = match as unknown as [string, StartType, string];
    const deleteBranch = await context.prompter.pick(
      [
        { label: 'Remove the worktree', description: 'keep the local branch', value: false },
        { label: 'Remove the worktree and delete the local branch', description: 'the remote branch is never deleted', value: true },
      ],
      { title: `Gitflow: remove ${worktree.path} (${worktree.branch})?` },
    );
    if (deleteBranch === undefined) {
      return;
    }
    const cwd = groupCwd(group);
    const run = (force: boolean) =>
      context.lock.run(group.key, () =>
        context.progress.run(`Gitflow: removing ${worktree.path}`, (signal) =>
          context.gitflow.worktreeRemove(cwd, { type, name, deleteBranch, force }, { signal }),
        ),
      );
    let result;
    try {
      result = await run(false);
    } catch (error) {
      if (!(error instanceof GitflowCommandError) || error.exitCode !== 1 || !error.message.includes('--force')) {
        await reportFailure(context, error);
        return;
      }
      const confirmed = await context.prompter.confirm(`Remove ${worktree.path} anyway?`, error.message, 'Remove Anyway');
      if (!confirmed) {
        return;
      }
      try {
        result = await run(true);
      } catch (forced) {
        await reportFailure(context, forced);
        return;
      }
    }
    context.refreshWorktrees();
    const deleted = result.branchDeleted ? ` and deleted the local branch ${result.branch}` : '';
    await context.notifier.info(`Gitflow: removed the worktree ${result.path}${deleted}.`);
  };
}

/** The worktree data of a Worktrees view node. */
export function worktreeTarget(target: unknown): WorktreeNodeData | undefined {
  if (typeof target === 'object' && target !== null) {
    const { worktree } = target as { worktree?: unknown };
    if (typeof worktree === 'object' && worktree !== null && typeof (worktree as { path?: unknown }).path === 'string') {
      return worktree as WorktreeNodeData;
    }
  }
  return undefined;
}

/** Why the extension does not offer to remove a worktree, or undefined. */
export function removalBlocker(worktree: WorktreeNodeData, context: Pick<CommandContext, 'workspace'>): string | undefined {
  if (worktree.prunable) {
    return "its directory is missing; run 'git worktree prune'";
  }
  if (worktree.main) {
    return 'it is the main worktree of the repository';
  }
  if (worktree.branchType === 'main' || worktree.branchType === 'develop') {
    return `it holds the long-lived ${worktree.branchType} branch`;
  }
  if (isOpen(worktree.path, context.workspace.current())) {
    return 'it is open in this window';
  }
  return undefined;
}

/** True when a workspace folder is the worktree or inside it. */
export function isOpen(path: string, folders: readonly string[], platform: NodeJS.Platform = process.platform): boolean {
  return folders.some((folder) => isSameOrInside(folder, path, platform));
}

/** Where to run commands on the group: the container, else the main worktree. */
export function groupCwd(group: WorktreeGroup): string {
  return group.layout.containerDir ?? group.worktrees.find((worktree) => worktree.main)?.path ?? group.commonDir;
}

export function nodeData(worktree: WorktreeInfo, group: WorktreeGroup): WorktreeNodeData {
  return {
    path: worktree.path,
    branch: worktree.branch,
    branchType: worktree.branchType,
    groupKey: group.key,
    main: worktree.main,
    prunable: worktree.prunable,
  };
}

function withWorktree(context: CommandContext, title: string, action: (worktree: WorktreeNodeData) => Promise<void>) {
  return async (target?: unknown): Promise<void> => {
    const worktree = worktreeTarget(target) ?? (await pickWorktree(context, title, (data) => !data.prunable));
    if (worktree !== undefined) {
      await action(worktree);
    }
  };
}

async function pickWorktree(
  context: CommandContext,
  title: string,
  include: (worktree: WorktreeNodeData) => boolean,
): Promise<WorktreeNodeData | undefined> {
  const items = context.registry
    .groups()
    .flatMap((group) => group.worktrees.map((worktree) => nodeData(worktree, group)))
    .filter(include)
    .map((data) => ({ label: data.branch ?? '(detached)', description: data.path, value: data }));
  if (items.length === 0) {
    await context.notifier.warn('Gitflow: no worktree to choose from.');
    return undefined;
  }
  return context.prompter.pick(items, { title: `Gitflow: ${title}`, placeholder: 'Worktree' });
}

