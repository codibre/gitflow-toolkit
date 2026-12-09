import type { StartRequest, StartType, WorkBranchType, WorktreeAddRequest } from '@codibre/gitflow-toolkit-client';
import { startOutcome } from '../messages';
import type { PickItem } from '../ports';
import type { Repository } from '../repositories';
import { validateBranchName, validateVersion } from '../validation';
import {
  type CommandContext,
  currentStatus,
  ensureIdle,
  groupLockKey,
  pickRepository,
  remoteName,
  runAction,
  usesWorktrees,
} from './context';
import { runWorktreeAdd } from './worktreeAdd';

const WORK_TYPES: readonly PickItem<WorkBranchType>[] = [
  { label: 'feat', description: 'a new feature', value: 'feat' },
  { label: 'bugfix', description: 'a fix for develop', value: 'bugfix' },
  { label: 'chore', description: 'maintenance', value: 'chore' },
  { label: 'docs', description: 'documentation', value: 'docs' },
];

export const ALL_TYPES: readonly PickItem<StartType>[] = [
  ...WORK_TYPES,
  { label: 'release', description: 'the next release, bumped and pushed', value: 'release' },
  { label: 'hotfix', description: 'a fix for main, bumped and pushed', value: 'hotfix' },
];

/** A start request the user confirmed, with a label for progress titles. */
export interface AskedRequest {
  request: StartRequest;
  label: string;
}

/** gitflow.start.work: type QuickPick, validated name InputBox, no push. */
export function startWork(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const repository = await idleRepository(context, target);
    if (repository === undefined) {
      return;
    }
    const type = await context.prompter.pick(WORK_TYPES, { title: 'Gitflow: start a work branch', placeholder: 'Branch type' });
    if (type === undefined) {
      return;
    }
    const asked = await askWorkRequest(context, type);
    if (asked !== undefined) {
      await runStart(context, repository, asked);
    }
  };
}

/** gitflow.start.release: next minor, next major or an explicit version; confirmed. */
export function startRelease(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const repository = await idleRepository(context, target);
    if (repository === undefined) {
      return;
    }
    const asked = await askReleaseRequest(context, repository);
    if (asked !== undefined) {
      await runStart(context, repository, asked);
    }
  };
}

/** gitflow.start.hotfix: confirmed, version computed by the CLI. */
export function startHotfix(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const repository = await idleRepository(context, target);
    if (repository === undefined) {
      return;
    }
    const asked = await askHotfixRequest(context, repository);
    if (asked !== undefined) {
      await runStart(context, repository, asked);
    }
  };
}

/** The prompts of a start type; undefined when the user cancels. */
export function askRequest(context: CommandContext, repository: Repository, type: StartType): Promise<AskedRequest | undefined> {
  switch (type) {
    case 'release':
      return askReleaseRequest(context, repository);
    case 'hotfix':
      return askHotfixRequest(context, repository);
    default:
      return askWorkRequest(context, type);
  }
}

/**
 * In a worktree layout every start creates a worktree (`worktree add`), so
 * long-lived worktrees such as develop are never switched; in a plain
 * repository it is `start`, as before.
 */
export async function runStart(context: CommandContext, repository: Repository, asked: AskedRequest): Promise<void> {
  if (usesWorktrees(repository)) {
    await runWorktreeAdd(context, repository, asked.request as WorktreeAddRequest, `Gitflow: creating a worktree for ${asked.label}`);
    return;
  }
  await runAction(context, repository, {
    title: `Gitflow: starting ${asked.label}`,
    call: (signal) => context.gitflow.start(repository.root, asked.request, { signal }),
    outcome: startOutcome,
  });
}

async function idleRepository(context: CommandContext, target: unknown): Promise<Repository | undefined> {
  const repository = await pickRepository(context, target);
  if (repository === undefined) {
    return undefined;
  }
  const key = usesWorktrees(repository) ? groupLockKey(repository) : repository.root;
  return (await ensureIdle(context, repository, key)) ? repository : undefined;
}

async function askWorkRequest(context: CommandContext, type: WorkBranchType): Promise<AskedRequest | undefined> {
  const name = await context.prompter.input({
    title: `Gitflow: start ${type}`,
    prompt: `Name of the ${type} branch (${type}/<name>), starting with the work item ID`,
    placeholder: '1234-login-form',
    validate: validateBranchName,
  });
  return name === undefined ? undefined : { request: { type, name }, label: `${type}/${name}` };
}

type ReleaseChoice = 'minor' | 'major' | 'explicit';

async function askReleaseRequest(context: CommandContext, repository: Repository): Promise<AskedRequest | undefined> {
  const status = await currentStatus(context, repository);
  const choice = await context.prompter.pick<ReleaseChoice>(
    [
      { label: 'Next minor', description: status?.next.release ?? undefined, value: 'minor' },
      { label: 'Next major', description: status?.next.majorRelease ?? undefined, value: 'major' },
      { label: 'Explicit version…', value: 'explicit' },
    ],
    { title: 'Gitflow: start a release', placeholder: 'Version of the release' },
  );
  if (choice === undefined) {
    return undefined;
  }
  let request: StartRequest;
  let version: string | undefined;
  if (choice === 'explicit') {
    version = await context.prompter.input({
      title: 'Gitflow: start a release',
      prompt: 'Version of the release (X.Y.Z)',
      placeholder: status?.next.release ?? '1.0.0',
      validate: validateVersion,
    });
    if (version === undefined) {
      return undefined;
    }
    request = { type: 'release', version };
  } else {
    version = (choice === 'major' ? status?.next.majorRelease : status?.next.release) ?? undefined;
    request = { type: 'release', bump: choice };
  }
  const label = version ?? `the next ${choice} version`;
  const develop = status?.config.developBranch ?? 'develop';
  const where = usesWorktrees(repository) ? ' in a new worktree' : '';
  const confirmed = await context.prompter.confirm(
    `Start release ${label} in ${repository.name}?`,
    `The release branch starts from ${develop}${where}, its version is bumped and committed, and it is pushed to ${remoteName(status)}.`,
    'Start and Push',
  );
  return confirmed ? { request, label: `release ${label}` } : undefined;
}

async function askHotfixRequest(context: CommandContext, repository: Repository): Promise<AskedRequest | undefined> {
  const status = await currentStatus(context, repository);
  const label = status?.next.hotfix ?? 'the next patch version';
  const main = status?.config.mainBranch ?? 'main';
  const where = usesWorktrees(repository) ? ' in a new worktree' : '';
  const confirmed = await context.prompter.confirm(
    `Start hotfix ${label} in ${repository.name}?`,
    `The hotfix branch starts from ${main}${where}, its version is bumped and committed, and it is pushed to ${remoteName(status)}.`,
    'Start and Push',
  );
  return confirmed ? { request: { type: 'hotfix' }, label: `hotfix ${label}` } : undefined;
}
