import { finishOutcome, syncOutcome, tagOutcome } from '../messages';
import { type CommandContext, currentStatus, ensureIdle, pickRepository, remoteName, runAction } from './context';

/** gitflow.finish: pushes the current branch and opens its pull request; confirmed. */
export function finish(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const repository = await pickRepository(context, target);
    if (repository === undefined || !(await ensureIdle(context, repository))) {
      return;
    }
    const status = await currentStatus(context, repository);
    const branch = status?.branch ?? 'the current branch';
    const confirmed = await context.prompter.confirm(
      `Finish ${branch} in ${repository.name}?`,
      `${branch} is pushed to ${remoteName(status)} and its pull request is opened (never merged).`,
      'Push and Open Pull Request',
    );
    if (!confirmed) {
      return;
    }
    await runAction(context, repository, {
      title: `Gitflow: finishing ${branch}`,
      call: (signal) => context.gitflow.finish(repository.root, { signal }),
      outcome: finishOutcome,
    });
  };
}

/** gitflow.sync: opens the back-merge pull request from main; confirmed. */
export function sync(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const repository = await pickRepository(context, target);
    if (repository === undefined || !(await ensureIdle(context, repository))) {
      return;
    }
    const status = await currentStatus(context, repository);
    const main = status?.config.mainBranch ?? 'main';
    const confirmed = await context.prompter.confirm(
      `Sync ${main} back in ${repository.name}?`,
      `Opens the pull request that merges ${main} back into the open release or ${status?.config.developBranch ?? 'develop'} on ${remoteName(status)}.`,
      'Open Pull Request',
    );
    if (!confirmed) {
      return;
    }
    await runAction(context, repository, {
      title: `Gitflow: syncing ${main}`,
      call: (signal) => context.gitflow.sync(repository.root, { signal }),
      outcome: syncOutcome,
    });
  };
}

/** gitflow.tag: creates and pushes the version tag; confirmed. */
export function tag(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const repository = await pickRepository(context, target);
    if (repository === undefined || !(await ensureIdle(context, repository))) {
      return;
    }
    const status = await currentStatus(context, repository);
    const name = status?.version ? `${status.config.tagPrefix}${status.version.current}` : 'the version tag';
    const confirmed = await context.prompter.confirm(
      `Create tag ${name} in ${repository.name}?`,
      `The tag is created on ${status?.branch ?? 'the current commit'} and pushed to ${remoteName(status)}.`,
      'Tag and Push',
    );
    if (!confirmed) {
      return;
    }
    await runAction(context, repository, {
      title: `Gitflow: tagging ${name}`,
      call: (signal) => context.gitflow.tag(repository.root, { signal }),
      outcome: tagOutcome,
    });
  };
}
