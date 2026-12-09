import type { StatusResult } from '@codibre/gitflow-toolkit-client';
import { targetRoot } from '../actions';
import type { RepositoryLock } from '../lock';
import { failureMessage, type Outcome } from '../messages';
import type { GitflowApi, Notifier, Opener, OutputLog, ProgressReporter, Prompter, WorkspaceFolders } from '../ports';
import type { Repository, RepositoryRegistry } from '../repositories';
import type { OpenAfterCreate } from '../settings';
import type { SetupErrorReporter } from '../setupErrors';
import type { StatusStore } from '../statusStore';

export const OPEN_PULL_REQUEST = 'Open Pull Request';
export const SHOW_OUTPUT = 'Show Output';

/** Everything a command handler needs; faked in unit tests. */
export interface CommandContext {
  gitflow: GitflowApi;
  registry: Pick<RepositoryRegistry, 'list' | 'find' | 'groups' | 'group'>;
  store: Pick<StatusStore, 'get' | 'refresh'>;
  lock: RepositoryLock;
  prompter: Prompter;
  notifier: Notifier;
  opener: Opener;
  progress: ProgressReporter;
  output: OutputLog;
  setup: SetupErrorReporter;
  /** Last pull request or compare URL per repository root, this session. */
  pullRequests: Map<string, string>;
  workspace: WorkspaceFolders;
  /** The gitflow.worktree.openAfterCreate setting, read when needed. */
  openAfterCreate: () => OpenAfterCreate;
  /** Rescans the workspace after worktrees were added or removed. */
  refreshWorktrees: () => void;
}

/**
 * True when start commands create a worktree: the repository is a worktree
 * of a container or of a clone with several worktrees.
 */
export function usesWorktrees(repository: Repository): boolean {
  return repository.kind === 'worktree' || repository.kind === 'container';
}

/** Commands that change the shared repository (worktree add/remove) lock the whole group. */
export function groupLockKey(repository: Repository): string {
  return repository.groupKey ?? repository.root;
}

/**
 * The repository a command runs on: the node it was invoked from, the only
 * repository, or the one the user picks.
 */
export async function pickRepository(context: CommandContext, target: unknown): Promise<Repository | undefined> {
  const root = targetRoot(target);
  const fromTarget = root === undefined ? undefined : context.registry.find(root);
  if (fromTarget !== undefined) {
    return fromTarget;
  }
  const repositories = context.registry.list();
  if (repositories.length === 0) {
    await context.notifier.warn('Gitflow: no git repository found in the workspace folders.', SHOW_OUTPUT).then((choice) => {
      if (choice === SHOW_OUTPUT) {
        context.output.show();
      }
    });
    return undefined;
  }
  if (repositories.length === 1) {
    return repositories[0];
  }
  return context.prompter.pick(
    repositories.map((repository) => ({ label: repository.name, description: repository.root, value: repository })),
    { title: 'Gitflow: choose a repository' },
  );
}

/** False (after telling the user) when a mutating command already runs there. */
export async function ensureIdle(context: CommandContext, repository: Repository, key: string = repository.root): Promise<boolean> {
  if (!context.lock.isBusy(key)) {
    return true;
  }
  await context.notifier.warn(`A gitflow command is already running for ${repository.name}.`);
  return false;
}

/** The cached status, or a fresh one when none is cached yet. */
export async function currentStatus(context: CommandContext, repository: Repository): Promise<StatusResult | undefined> {
  const cached = context.store.get(repository.root)?.status;
  if (cached !== undefined) {
    return cached;
  }
  try {
    return await context.gitflow.status(repository.root);
  } catch (error) {
    await reportFailure(context, error);
    return undefined;
  }
}

export interface ActionRun<R> {
  /** Progress title, e.g. "Gitflow: finishing feat/x". */
  title: string;
  call: (signal: AbortSignal) => Promise<R>;
  outcome: (result: R) => Outcome;
}

/**
 * Runs a mutating command under the repository lock with progress, then
 * reports its outcome (with "Open Pull Request" when a URL exists) or its
 * failure (with "Show Output"), and refreshes the status.
 */
export async function runAction<R>(context: CommandContext, repository: Repository, run: ActionRun<R>): Promise<void> {
  let outcome: Outcome;
  try {
    const result = await context.lock.run(repository.root, () => context.progress.run(run.title, run.call));
    outcome = run.outcome(result);
  } catch (error) {
    context.store.refresh(repository.root);
    await reportFailure(context, error);
    return;
  }
  context.store.refresh(repository.root);
  if (outcome.url !== undefined) {
    context.pullRequests.set(repository.root, outcome.url);
  }
  const choice = await context.notifier.info(`Gitflow: ${outcome.message}`, ...(outcome.url === undefined ? [] : [OPEN_PULL_REQUEST]));
  if (choice === OPEN_PULL_REQUEST && outcome.url !== undefined) {
    await context.opener.openExternal(outcome.url);
  }
}

export async function reportFailure(context: CommandContext, error: unknown): Promise<void> {
  if (context.setup.report(error)) {
    return;
  }
  const choice = await context.notifier.error(`Gitflow: ${failureMessage(error)}`, SHOW_OUTPUT);
  if (choice === SHOW_OUTPUT) {
    context.output.show();
  }
}

/** The remote the CLI pushes to, for confirmation messages. */
export function remoteName(status: StatusResult | undefined): string {
  return status?.remote?.name ?? status?.config.remote ?? 'the remote';
}
