import { GitflowCommandError } from '@codibre/gitflow-toolkit-client';
import { describe, expect, it } from 'vitest';
import { finish, sync, tag } from '../../src/commands/finish';
import { openPullRequest, showActions } from '../../src/commands/navigation';
import { APP, testContext } from './context';

describe('gitflow.finish', () => {
  it('confirms naming the branch and remote, then offers the pull request', async () => {
    const context = testContext();
    context.prompter.confirms = [true];
    context.notifier.answers = ['Open Pull Request'];

    await finish(context)();

    expect(context.prompter.confirmCalls[0]).toMatchObject({ message: 'Finish feat/login in app?', action: 'Push and Open Pull Request' });
    expect(context.prompter.confirmCalls[0]?.detail).toContain('pushed to origin');
    expect(context.notifier.shown[0]).toEqual({
      level: 'info',
      message: 'Gitflow: Pushed feat/login. Opened the pull request feat/login → develop. Merge it with rebase.',
      actions: ['Open Pull Request'],
    });
    expect(context.opener.openExternal).toHaveBeenCalledWith('https://github.com/o/app/pull/7');
    expect(context.pullRequests.get(APP.root)).toBe('https://github.com/o/app/pull/7');
  });

  it('runs nothing when the confirmation is cancelled', async () => {
    const context = testContext();
    context.prompter.confirms = [false];

    await finish(context)();

    expect(context.gitflow.finish).not.toHaveBeenCalled();
  });

  it('mentions a push that happened before the failure', async () => {
    const context = testContext();
    context.prompter.confirms = [true];
    context.gitflow.finish.mockRejectedValueOnce(
      new GitflowCommandError({ command: 'finish', exitCode: 1, message: 'gh pr create failed', result: { pushed: true }, warnings: [], stderr: '' }),
    );

    await finish(context)();

    expect(context.notifier.shown[0]).toEqual({
      level: 'error',
      message: 'Gitflow: gitflow finish failed: gh pr create failed The branch was pushed, but the command did not complete.',
      actions: ['Show Output'],
    });
  });
});

describe('gitflow.sync', () => {
  it('confirms and reports when there is nothing to sync', async () => {
    const context = testContext();
    context.prompter.confirms = [true];

    await sync(context)();

    expect(context.prompter.confirmCalls[0]?.message).toBe('Sync main back in app?');
    expect(context.notifier.shown[0]).toEqual({ level: 'info', message: 'Gitflow: Nothing to sync: develop already contains main.', actions: [] });
  });

  it('offers the compare page when gh is unavailable', async () => {
    const context = testContext();
    context.prompter.confirms = [true];
    context.gitflow.sync.mockResolvedValueOnce({
      base: 'develop',
      head: 'main',
      upToDate: false,
      pullRequest: null,
      compareUrl: 'https://github.com/o/app/compare/develop...main?expand=1',
      mergeMethod: 'merge',
    });

    await sync(context)();

    expect(context.notifier.shown[0]?.actions).toEqual(['Open Pull Request']);
  });
});

describe('gitflow.tag', () => {
  it('confirms naming the tag and remote', async () => {
    const context = testContext();
    context.prompter.confirms = [true];

    await tag(context)();

    expect(context.prompter.confirmCalls[0]).toMatchObject({ message: 'Create tag v1.4.2 in app?', action: 'Tag and Push' });
    expect(context.gitflow.tag).toHaveBeenCalledWith('/work/app', expect.anything());
    expect(context.notifier.shown[0]?.message).toBe('Gitflow: Created tag v1.4.2 on abcdef0 and pushed it.');
  });

  it('runs nothing when the confirmation is cancelled', async () => {
    const context = testContext();

    await tag(context)();

    expect(context.gitflow.tag).not.toHaveBeenCalled();
  });
});

describe('gitflow.openPullRequest', () => {
  it('opens the last pull request of the repository', async () => {
    const context = testContext();
    context.pullRequests.set(APP.root, 'https://github.com/o/app/pull/7');

    await openPullRequest(context)();

    expect(context.opener.openExternal).toHaveBeenCalledWith('https://github.com/o/app/pull/7');
  });

  it('explains when no pull request is known', async () => {
    const context = testContext();

    await openPullRequest(context)();

    expect(context.opener.openExternal).not.toHaveBeenCalled();
    expect(context.notifier.shown[0]?.message).toContain('no pull request was opened for app');
  });
});

describe('gitflow.showActions', () => {
  it('runs the action picked for the repository', async () => {
    const context = testContext();
    const executed: unknown[][] = [];
    context.prompter.picks = ['$(rocket) Start release'];

    await showActions(context, (...args) => Promise.resolve(executed.push(args)))();

    expect(context.prompter.pickCalls[0]?.descriptions[1]).toBe("run 'gitflow start release' from develop");
    expect(executed).toEqual([['gitflow.start.release', { repoRoot: '/work/app' }]]);
  });
});
