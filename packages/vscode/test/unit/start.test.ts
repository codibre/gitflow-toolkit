import { describe, expect, it } from 'vitest';
import { startHotfix, startRelease, startWork } from '../../src/commands/start';
import { APP, LIB, testContext } from './context';
import { status } from './fixtures';

describe('gitflow.start.work', () => {
  it('asks for the type and the name, then starts the branch', async () => {
    const context = testContext();
    context.prompter.picks = ['feat'];
    context.prompter.inputs = ['123-login.form'];

    await startWork(context)();

    expect(context.prompter.pickCalls[0]?.labels).toEqual(['feat', 'bugfix', 'chore', 'docs']);
    expect(context.gitflow.start).toHaveBeenCalledWith('/work/app', { type: 'feat', name: '123-login.form' }, expect.anything());
    expect(context.prompter.confirmCalls).toEqual([]);
    expect(context.notifier.shown).toEqual([{ level: 'info', message: 'Gitflow: Started feat/x from origin/develop.', actions: [] }]);
    expect(context.refreshed).toEqual(['/work/app']);
  });

  it('validates the name as the user types', async () => {
    const context = testContext();
    context.prompter.picks = ['bugfix'];

    await startWork(context)();
    const validate = context.prompter.inputCalls[0]?.validate ?? (() => 'missing');

    expect(['Feat', '-x', 'a b'].map(validate)).toEqual([expect.any(String), expect.any(String), expect.any(String)]);
    expect(validate('123-login.form')).toBeUndefined();
  });

  it.each([
    ['the type', [], []],
    ['the name', ['feat'], []],
  ])('runs nothing when the user cancels %s', async (_label, picks, inputs) => {
    const context = testContext();
    context.prompter.picks = picks;
    context.prompter.inputs = inputs;

    await startWork(context)();

    expect(context.gitflow.start).not.toHaveBeenCalled();
  });

  it('runs on the repository of the node it was invoked from', async () => {
    const context = testContext({ repositories: [APP, LIB] });
    context.prompter.picks = ['docs'];
    context.prompter.inputs = ['readme'];

    await startWork(context)({ repoRoot: '/work/lib' });

    expect(context.prompter.pickCalls.map((call) => call.title)).toEqual(['Gitflow: start a work branch']);
    expect(context.gitflow.start).toHaveBeenCalledWith('/work/lib', { type: 'docs', name: 'readme' }, expect.anything());
  });

  it('asks which repository when there are several', async () => {
    const context = testContext({ repositories: [APP, LIB] });
    context.prompter.picks = ['lib', 'chore'];
    context.prompter.inputs = ['deps'];

    await startWork(context)();

    expect(context.prompter.pickCalls[0]).toMatchObject({ title: 'Gitflow: choose a repository', labels: ['app', 'lib'] });
    expect(context.gitflow.start).toHaveBeenCalledWith('/work/lib', { type: 'chore', name: 'deps' }, expect.anything());
  });

  it('warns when there is no repository', async () => {
    const context = testContext({ repositories: [] });

    await startWork(context)();

    expect(context.notifier.shown[0]?.message).toContain('no git repository found');
    expect(context.prompter.pickCalls).toEqual([]);
  });

  it('refuses while another command runs for the repository', async () => {
    const context = testContext();
    let release: () => void = () => undefined;
    const running = context.lock.run(APP.root, () => new Promise<void>((resolve) => (release = resolve)));

    await startWork(context)();
    release();
    await running;

    expect(context.notifier.shown).toEqual([{ level: 'warn', message: 'A gitflow command is already running for app.', actions: [] }]);
    expect(context.prompter.pickCalls).toEqual([]);
  });

  it('shows the CLI error with Show Output', async () => {
    const context = testContext();
    context.prompter.picks = ['feat'];
    context.prompter.inputs = ['x'];
    context.notifier.answers = ['Show Output'];
    context.gitflow.start.mockRejectedValueOnce(new Error("branch 'feat/x' already exists locally"));

    await startWork(context)();

    expect(context.notifier.shown).toEqual([
      { level: 'error', message: "Gitflow: branch 'feat/x' already exists locally", actions: ['Show Output'] },
    ]);
    expect(context.output.show).toHaveBeenCalled();
    expect(context.refreshed).toEqual(['/work/app']);
  });
});

describe('gitflow.start.release', () => {
  it('offers the next versions from status', async () => {
    const context = testContext();
    context.prompter.picks = ['Next major'];
    context.prompter.confirms = [true];

    await startRelease(context)();

    expect(context.prompter.pickCalls[0]).toMatchObject({
      labels: ['Next minor', 'Next major', 'Explicit version…'],
      descriptions: ['1.5.0', '2.0.0', undefined],
    });
    expect(context.prompter.confirmCalls[0]).toMatchObject({ message: 'Start release 2.0.0 in app?', action: 'Start and Push' });
    expect(context.prompter.confirmCalls[0]?.detail).toContain('pushed to origin');
    expect(context.gitflow.start).toHaveBeenCalledWith('/work/app', { type: 'release', bump: 'major' }, expect.anything());
  });

  it('starts the next minor release', async () => {
    const context = testContext();
    context.prompter.picks = ['Next minor'];
    context.prompter.confirms = [true];

    await startRelease(context)();

    expect(context.gitflow.start).toHaveBeenCalledWith('/work/app', { type: 'release', bump: 'minor' }, expect.anything());
  });

  it('validates an explicit version', async () => {
    const context = testContext();
    context.prompter.picks = ['Explicit'];
    context.prompter.inputs = ['3.1.0'];
    context.prompter.confirms = [true];

    await startRelease(context)();
    const validate = context.prompter.inputCalls[0]?.validate ?? (() => 'missing');

    expect(validate('3.1')).toEqual(expect.any(String));
    expect(validate('3.1.0')).toBeUndefined();
    expect(context.prompter.confirmCalls[0]?.message).toBe('Start release 3.1.0 in app?');
    expect(context.gitflow.start).toHaveBeenCalledWith('/work/app', { type: 'release', version: '3.1.0' }, expect.anything());
  });

  it('reads status when none is cached', async () => {
    const context = testContext({ status: undefined });
    context.prompter.picks = ['Next minor'];

    await startRelease(context)();

    expect(context.gitflow.status).toHaveBeenCalledWith('/work/app');
    expect(context.prompter.pickCalls[0]?.descriptions[0]).toBe('1.5.0');
  });

  it.each([
    ['the version choice', [], [], []],
    ['the explicit version', ['Explicit'], [], []],
    ['the confirmation', ['Next minor'], [], [false]],
  ])('runs nothing when the user cancels %s', async (_label, picks, inputs, confirms) => {
    const context = testContext();
    context.prompter.picks = picks;
    context.prompter.inputs = inputs;
    context.prompter.confirms = confirms;

    await startRelease(context)();

    expect(context.gitflow.start).not.toHaveBeenCalled();
  });
});

describe('gitflow.start.hotfix', () => {
  it('confirms with the next hotfix version, then starts it', async () => {
    const context = testContext();
    context.prompter.confirms = [true];
    context.gitflow.start.mockResolvedValueOnce({
      branch: 'hotfix/1.4.3',
      type: 'hotfix',
      base: 'origin/main',
      pushed: true,
      version: '1.4.3',
      commit: 'abc',
    });

    await startHotfix(context)();

    expect(context.prompter.confirmCalls[0]?.message).toBe('Start hotfix 1.4.3 in app?');
    expect(context.gitflow.start).toHaveBeenCalledWith('/work/app', { type: 'hotfix' }, expect.anything());
    expect(context.notifier.shown[0]?.message).toBe('Gitflow: Started hotfix/1.4.3 (version 1.4.3) from origin/main and pushed it.');
  });

  it('runs nothing when the confirmation is cancelled', async () => {
    const context = testContext({ status: status({ next: { release: null, majorRelease: null, hotfix: null } }) });

    await startHotfix(context)();

    expect(context.prompter.confirmCalls[0]?.message).toBe('Start hotfix the next patch version in app?');
    expect(context.gitflow.start).not.toHaveBeenCalled();
  });
});
