import { GitflowCommandError, type WorktreeAddRequest, type WorktreeAddResult } from '@codibre/gitflow-toolkit-client';
import { worktreeOutcome } from '../messages';
import type { Repository } from '../repositories';
import { type CommandContext, groupLockKey, reportFailure, SHOW_OUTPUT } from './context';

export const OPEN_IN_NEW_WINDOW = 'Open in New Window';
export const ADD_TO_WORKSPACE = 'Add to Workspace';
export const RETRY = 'Retry';
export const OPEN_ANYWAY = 'Open Anyway';

/**
 * Runs `worktree add` under the group lock, then offers to open the new
 * worktree (gitflow.worktree.openAfterCreate). A failed bootstrap keeps the
 * worktree: Retry resumes it, Open Anyway opens it as it is.
 */
export async function runWorktreeAdd(context: CommandContext, repository: Repository, request: WorktreeAddRequest, title: string): Promise<void> {
  let result: WorktreeAddResult;
  try {
    result = await context.lock.run(groupLockKey(repository), () =>
      context.progress.run(title, (signal) => context.gitflow.worktreeAdd(repository.root, request, { signal })),
    );
  } catch (error) {
    context.refreshWorktrees();
    await reportAddFailure(context, repository, error);
    return;
  }
  context.refreshWorktrees();
  if (result.bootstrap?.repoHook === 'untrusted') {
    const choice = await context.notifier.warn(
      "Gitflow: the repository hook was skipped because this repository is not trusted. Run 'git config gitflow.trustHooks true' to trust it.",
      SHOW_OUTPUT,
    );
    if (choice === SHOW_OUTPUT) {
      context.output.show();
    }
  }
  await offerToOpen(context, result.path, `Gitflow: ${worktreeOutcome(result).message}`);
}

async function reportAddFailure(context: CommandContext, repository: Repository, error: unknown): Promise<void> {
  const path = bootstrapFailurePath(error);
  if (path === undefined || !(error instanceof GitflowCommandError)) {
    await reportFailure(context, error);
    return;
  }
  const choice = await context.notifier.error(`Gitflow: ${error.message}`, RETRY, OPEN_ANYWAY, SHOW_OUTPUT);
  if (choice === RETRY) {
    await runWorktreeAdd(context, repository, resumeRequest(error), 'Gitflow: resuming the worktree bootstrap');
  } else if (choice === OPEN_ANYWAY) {
    await openAs(context, path, context.openAfterCreate() === 'addToWorkspace' ? 'addToWorkspace' : 'newWindow');
  } else if (choice === SHOW_OUTPUT) {
    context.output.show();
  }
}

/** The worktree path when the failure happened after the worktree was created (bootstrap). */
function bootstrapFailurePath(error: unknown): string | undefined {
  if (!(error instanceof GitflowCommandError)) {
    return undefined;
  }
  const { path, bootstrap } = error.result as { path?: unknown; bootstrap?: Record<string, unknown> };
  if (typeof path !== 'string' || bootstrap === undefined || !Object.values(bootstrap).includes('failed')) {
    return undefined;
  }
  return path;
}

/** Running the same add again resumes; a new release or hotfix is attached by its version. */
function resumeRequest(error: GitflowCommandError): WorktreeAddRequest {
  const { type, name } = error.result as { type: WorktreeAddResult['type']; name: string };
  if (type === 'release' || type === 'hotfix') {
    return { type, existing: name };
  }
  return { type, name };
}

/** Applies gitflow.worktree.openAfterCreate after a success message. */
export async function offerToOpen(context: CommandContext, path: string, message: string): Promise<void> {
  const setting = context.openAfterCreate();
  if (setting !== 'ask') {
    await context.notifier.info(message);
    await openAs(context, path, setting);
    return;
  }
  const choice = await context.notifier.info(message, OPEN_IN_NEW_WINDOW, ADD_TO_WORKSPACE);
  if (choice === OPEN_IN_NEW_WINDOW) {
    await openAs(context, path, 'newWindow');
  } else if (choice === ADD_TO_WORKSPACE) {
    await openAs(context, path, 'addToWorkspace');
  }
}

async function openAs(context: CommandContext, path: string, how: 'newWindow' | 'addToWorkspace' | 'none'): Promise<void> {
  if (how === 'newWindow') {
    await context.workspace.openInNewWindow(path);
  } else if (how === 'addToWorkspace') {
    await context.workspace.addToWorkspace(path);
  }
}
