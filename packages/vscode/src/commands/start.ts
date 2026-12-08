import type { StartRequest, WorkBranchType } from '@codibre/gitflow-toolkit-client';
import { startOutcome } from '../messages';
import type { PickItem } from '../ports';
import { validateBranchName, validateVersion } from '../validation';
import { type CommandContext, currentStatus, ensureIdle, pickRepository, remoteName, runAction } from './context';

const WORK_TYPES: readonly PickItem<WorkBranchType>[] = [
  { label: 'feat', description: 'a new feature', value: 'feat' },
  { label: 'bugfix', description: 'a fix for develop', value: 'bugfix' },
  { label: 'chore', description: 'maintenance', value: 'chore' },
  { label: 'docs', description: 'documentation', value: 'docs' },
];

/** gitflow.start.work: type QuickPick, validated name InputBox, no push. */
export function startWork(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const repository = await pickRepository(context, target);
    if (repository === undefined || !(await ensureIdle(context, repository))) {
      return;
    }
    const type = await context.prompter.pick(WORK_TYPES, { title: 'Gitflow: start a work branch', placeholder: 'Branch type' });
    if (type === undefined) {
      return;
    }
    const name = await context.prompter.input({
      title: `Gitflow: start ${type}`,
      prompt: `Name of the ${type} branch (${type}/<name>), starting with the work item ID`,
      placeholder: '1234-login-form',
      validate: validateBranchName,
    });
    if (name === undefined) {
      return;
    }
    await runAction(context, repository, {
      title: `Gitflow: starting ${type}/${name}`,
      call: (signal) => context.gitflow.start(repository.root, { type, name }, { signal }),
      outcome: startOutcome,
    });
  };
}

type ReleaseChoice = 'minor' | 'major' | 'explicit';

/** gitflow.start.release: next minor, next major or an explicit version; confirmed. */
export function startRelease(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const repository = await pickRepository(context, target);
    if (repository === undefined || !(await ensureIdle(context, repository))) {
      return;
    }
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
      return;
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
        return;
      }
      request = { type: 'release', version };
    } else {
      version = (choice === 'major' ? status?.next.majorRelease : status?.next.release) ?? undefined;
      request = { type: 'release', bump: choice };
    }
    const label = version ?? `the next ${choice} version`;
    const develop = status?.config.developBranch ?? 'develop';
    const confirmed = await context.prompter.confirm(
      `Start release ${label} in ${repository.name}?`,
      `The release branch starts from ${develop}, its version is bumped and committed, and it is pushed to ${remoteName(status)}.`,
      'Start and Push',
    );
    if (!confirmed) {
      return;
    }
    await runAction(context, repository, {
      title: `Gitflow: starting release ${label}`,
      call: (signal) => context.gitflow.start(repository.root, request, { signal }),
      outcome: startOutcome,
    });
  };
}

/** gitflow.start.hotfix: confirmed, version computed by the CLI. */
export function startHotfix(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const repository = await pickRepository(context, target);
    if (repository === undefined || !(await ensureIdle(context, repository))) {
      return;
    }
    const status = await currentStatus(context, repository);
    const label = status?.next.hotfix ?? 'the next patch version';
    const main = status?.config.mainBranch ?? 'main';
    const confirmed = await context.prompter.confirm(
      `Start hotfix ${label} in ${repository.name}?`,
      `The hotfix branch starts from ${main}, its version is bumped and committed, and it is pushed to ${remoteName(status)}.`,
      'Start and Push',
    );
    if (!confirmed) {
      return;
    }
    await runAction(context, repository, {
      title: `Gitflow: starting hotfix ${label}`,
      call: (signal) => context.gitflow.start(repository.root, { type: 'hotfix' }, { signal }),
      outcome: startOutcome,
    });
  };
}
