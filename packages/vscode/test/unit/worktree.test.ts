import { GitflowCommandError } from '@codibre/gitflow-toolkit-client';
import { describe, expect, it } from 'vitest';
import { startRelease, startWork } from '../../src/commands/start';
import { addWorktree, openWorktree, removalBlocker, removeWorktree, revealWorktree } from '../../src/commands/worktree';
import { ADD_TO_WORKSPACE, OPEN_ANYWAY, OPEN_IN_NEW_WINDOW, RETRY } from '../../src/commands/worktreeAdd';
import type { Repository, WorktreeGroup } from '../../src/repositories';
import { StatusStore } from '../../src/statusStore';
import { actionsTree } from '../../src/views/actionsTree';
import type { WorktreeNodeData } from '../../src/views/node';
import { statusTree } from '../../src/views/statusTree';
import { worktreesTree } from '../../src/views/worktreesTree';
import { APP, testContext } from './context';
import { status } from './fixtures';
import { CONTAINER_LIST, worktree } from './layout.test';

const GROUP: WorktreeGroup = {
  key: '/c/.bare',
  name: 'c',
  commonDir: '/c/.bare',
  layout: CONTAINER_LIST.layout,
  worktrees: CONTAINER_LIST.worktrees,
  folders: ['/c/develop'],
};
const DEVELOP: Repository = { root: '/c/develop', name: 'c: develop', folders: ['/c/develop'], kind: 'worktree', groupKey: GROUP.key };
const FEAT: WorktreeNodeData = { path: '/c/feat/x', branch: 'feat/x', branchType: 'feat', groupKey: GROUP.key, main: false, prunable: false };

function worktreeContext() {
  const context = testContext({ repositories: [DEVELOP], groups: [GROUP] });
  context.workspace.folders = ['/c/develop'];
  return context;
}

function bootstrapFailure(type = 'feat', name = 'x'): GitflowCommandError {
  return new GitflowCommandError({
    command: 'worktree add',
    exitCode: 1,
    message: 'the post-create hook failed',
    result: { type, name, path: `/c/${type}/${name}`, bootstrap: { submodules: 'done', repoHook: 'failed', userHook: 'skipped' } },
    warnings: [],
    stderr: '',
  });
}

describe('start in a worktree layout', () => {
  it('creates a worktree instead of switching branches (WT-XSTART-01)', async () => {
    const context = worktreeContext();
    context.prompter.picks = ['feat'];
    context.prompter.inputs = ['123-login'];

    await startWork(context)();

    expect(context.gitflow.start).not.toHaveBeenCalled();
    expect(context.gitflow.worktreeAdd).toHaveBeenCalledWith('/c/develop', { type: 'feat', name: '123-login' }, expect.anything());
    expect(context.worktreeRefreshes.count).toBe(1);
  });

  it('still switches branches in a plain repository', async () => {
    const context = testContext();
    context.prompter.picks = ['feat'];
    context.prompter.inputs = ['123-login'];

    await startWork(context)();

    expect(context.gitflow.worktreeAdd).not.toHaveBeenCalled();
    expect(context.gitflow.start).toHaveBeenCalled();
  });

  it('starts a release as a worktree', async () => {
    const context = worktreeContext();
    context.prompter.picks = ['Next minor'];
    context.prompter.confirms = [true];

    await startRelease(context)();

    expect(context.gitflow.worktreeAdd).toHaveBeenCalledWith('/c/develop', expect.objectContaining({ type: 'release' }), expect.anything());
  });

  it.each([
    [OPEN_IN_NEW_WINDOW, 'openInNewWindow'],
    [ADD_TO_WORKSPACE, 'addToWorkspace'],
  ] as const)('asks how to open the worktree: %s (WT-XSTART-02)', async (answer, method) => {
    const context = worktreeContext();
    context.prompter.picks = ['feat'];
    context.prompter.inputs = ['x'];
    context.notifier.answers = [answer];

    await startWork(context)();

    expect(context.notifier.shown[0]?.actions).toEqual([OPEN_IN_NEW_WINDOW, ADD_TO_WORKSPACE]);
    expect(context.workspace[method]).toHaveBeenCalledWith('/c/feat/x');
  });

  it.each([
    ['newWindow', 'openInNewWindow'],
    ['addToWorkspace', 'addToWorkspace'],
  ] as const)('follows openAfterCreate=%s without asking', async (setting, method) => {
    const context = worktreeContext();
    context.openAfterCreateSetting.value = setting;
    context.prompter.picks = ['feat'];
    context.prompter.inputs = ['x'];

    await startWork(context)();

    expect(context.notifier.shown[0]?.actions).toEqual([]);
    expect(context.workspace[method]).toHaveBeenCalledWith('/c/feat/x');
  });

  it('opens nothing with openAfterCreate=none', async () => {
    const context = worktreeContext();
    context.openAfterCreateSetting.value = 'none';
    context.prompter.picks = ['feat'];
    context.prompter.inputs = ['x'];

    await startWork(context)();

    expect(context.workspace.openInNewWindow).not.toHaveBeenCalled();
    expect(context.workspace.addToWorkspace).not.toHaveBeenCalled();
  });

  it('warns when the repository hook was skipped as untrusted (WT-XSTART-05)', async () => {
    const context = worktreeContext();
    context.openAfterCreateSetting.value = 'none';
    context.gitflow.worktreeAdd.mockResolvedValue({
      branch: 'feat/x',
      type: 'feat',
      name: 'x',
      path: '/c/feat/x',
      base: 'origin/develop',
      created: true,
      bootstrap: { submodules: 'none', repoHook: 'untrusted', userHook: 'none' },
    });
    context.prompter.picks = ['feat'];
    context.prompter.inputs = ['x'];

    await startWork(context)();

    expect(context.notifier.shown[0]).toMatchObject({ level: 'warn', message: expect.stringContaining('gitflow.trustHooks') });
  });

  it('retries a failed bootstrap by running the same add again (WT-XSTART-03)', async () => {
    const context = worktreeContext();
    context.openAfterCreateSetting.value = 'none';
    context.gitflow.worktreeAdd.mockRejectedValueOnce(bootstrapFailure());
    context.notifier.answers = [RETRY];
    context.prompter.picks = ['feat'];
    context.prompter.inputs = ['x'];

    await startWork(context)();

    expect(context.notifier.shown[0]?.actions).toEqual([RETRY, OPEN_ANYWAY, 'Show Output']);
    expect(context.gitflow.worktreeAdd).toHaveBeenNthCalledWith(2, '/c/develop', { type: 'feat', name: 'x' }, expect.anything());
  });

  it('resumes a release by attaching to its version', async () => {
    const context = worktreeContext();
    context.openAfterCreateSetting.value = 'none';
    context.gitflow.worktreeAdd.mockRejectedValueOnce(bootstrapFailure('release', '1.5.0'));
    context.notifier.answers = [RETRY];
    context.prompter.picks = ['feat'];
    context.prompter.inputs = ['x'];

    await startWork(context)();

    expect(context.gitflow.worktreeAdd).toHaveBeenNthCalledWith(2, '/c/develop', { type: 'release', existing: '1.5.0' }, expect.anything());
  });

  it('opens the worktree anyway after a failed bootstrap', async () => {
    const context = worktreeContext();
    context.gitflow.worktreeAdd.mockRejectedValueOnce(bootstrapFailure());
    context.notifier.answers = [OPEN_ANYWAY];
    context.prompter.picks = ['feat'];
    context.prompter.inputs = ['x'];

    await startWork(context)();

    expect(context.workspace.openInNewWindow).toHaveBeenCalledWith('/c/feat/x');
  });
});

describe('worktree commands', () => {
  it('adds a worktree of any type, in a plain repository too', async () => {
    const context = testContext();
    context.openAfterCreateSetting.value = 'none';
    context.prompter.picks = ['bugfix'];
    context.prompter.inputs = ['42-crash'];

    await addWorktree(context)();

    expect(context.prompter.pickCalls[0]?.labels).toEqual(['feat', 'bugfix', 'chore', 'docs', 'release', 'hotfix']);
    expect(context.gitflow.worktreeAdd).toHaveBeenCalledWith(APP.root, { type: 'bugfix', name: '42-crash' }, expect.anything());
  });

  it('opens and reveals the worktree of a view node', async () => {
    const context = worktreeContext();

    await openWorktree(context)({ worktree: FEAT });
    await revealWorktree(context)({ worktree: FEAT });

    expect(context.workspace.openInNewWindow).toHaveBeenCalledWith('/c/feat/x');
    expect(context.workspace.reveal).toHaveBeenCalledWith('/c/feat/x');
  });

  it('picks a worktree when run from the palette, without prunable ones', async () => {
    const context = testContext({ groups: [{ ...GROUP, worktrees: [...GROUP.worktrees, worktree({ path: '/c/gone', branch: 'feat/gone', prunable: true })] }] });
    context.prompter.picks = ['feat/x'];

    await openWorktree(context)();

    expect(context.prompter.pickCalls[0]?.labels).toEqual(['develop', 'feat/x']);
    expect(context.workspace.openInNewWindow).toHaveBeenCalledWith('/c/feat/x');
  });

  it('removes a worktree and deletes its branch from the container (WT-XMGT-02)', async () => {
    const context = worktreeContext();
    context.prompter.picks = ['Remove the worktree and delete'];

    await removeWorktree(context)({ worktree: FEAT });

    expect(context.gitflow.worktreeRemove).toHaveBeenCalledWith('/c', { type: 'feat', name: 'x', deleteBranch: true, force: false }, expect.anything());
    expect(context.worktreeRefreshes.count).toBe(1);
  });

  it('offers Remove Anyway when the CLI refuses, then forces (WT-XMGT-03)', async () => {
    const context = worktreeContext();
    context.gitflow.worktreeRemove.mockRejectedValueOnce(
      new GitflowCommandError({
        command: 'worktree remove',
        exitCode: 1,
        message: 'feat/x has commits not integrated into develop; use --force to remove it anyway',
        result: {},
        warnings: [],
        stderr: '',
      }),
    );
    context.prompter.picks = ['Remove the worktree'];
    context.prompter.confirms = [true];

    await removeWorktree(context)({ worktree: FEAT });

    expect(context.prompter.confirmCalls[0]?.action).toBe('Remove Anyway');
    expect(context.gitflow.worktreeRemove).toHaveBeenLastCalledWith('/c', { type: 'feat', name: 'x', deleteBranch: false, force: true }, expect.anything());
  });

  it('does not force when the user declines', async () => {
    const context = worktreeContext();
    context.gitflow.worktreeRemove.mockRejectedValueOnce(
      new GitflowCommandError({ command: 'worktree remove', exitCode: 1, message: 'dirty; use --force', result: {}, warnings: [], stderr: '' }),
    );
    context.prompter.picks = ['Remove the worktree'];

    await removeWorktree(context)({ worktree: FEAT });

    expect(context.gitflow.worktreeRemove).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the develop worktree', { ...FEAT, branch: 'develop', branchType: 'develop' as const }, 'long-lived develop'],
    ['the main worktree', { ...FEAT, main: true }, 'main worktree'],
    ['a worktree open in this window', { ...FEAT, path: '/c/develop' }, 'open in this window'],
    ['a prunable worktree', { ...FEAT, prunable: true }, 'prune'],
  ])('refuses to remove %s (WT-XMGT-04)', async (_label, data, reason) => {
    const context = worktreeContext();

    expect(removalBlocker(data, context)).toContain(reason);
    await removeWorktree(context)({ worktree: data });

    expect(context.gitflow.worktreeRemove).not.toHaveBeenCalled();
    expect(context.notifier.shown[0]?.level).toBe('warn');
  });
});

describe('views', () => {
  it('lists the worktrees with their state and actions', () => {
    const group = { ...GROUP, worktrees: [...GROUP.worktrees, worktree({ path: '/c/gone', branch: 'feat/gone', branchType: 'feat', prunable: true })] };

    const nodes = worktreesTree([group], ['/c/develop'], 'linux');

    expect(nodes.map((node) => [node.label, node.description, node.contextValue])).toEqual([
      ['develop', 'open', 'gitflow.worktree.protected'],
      ['feat/x', undefined, 'gitflow.worktree'],
      ['feat/gone', 'prunable', 'gitflow.worktree.prunable'],
    ]);
    expect(nodes[2]?.tooltip).toContain('git worktree prune');
  });

  it('nests the worktrees under one node per repository when there are several', () => {
    const nodes = worktreesTree([GROUP, { ...GROUP, key: '/d/.bare', name: 'd' }], [], 'linux');

    expect(nodes.map((node) => [node.label, node.children?.length])).toEqual([
      ['c', 2],
      ['d', 2],
    ]);
  });

  it('puts container repositories under the container, collapsed and lazy (WT-EXT-04)', () => {
    const lazy: Repository = { root: '/c/feat/x', name: 'c: feat/x', folders: ['/c'], kind: 'worktree', groupKey: GROUP.key, container: '/c', lazy: true };
    const develop: Repository = { ...lazy, root: '/c/develop', name: 'c: develop' };

    for (const nodes of [statusTree([APP, develop, lazy], () => undefined), actionsTree([APP, develop, lazy], () => undefined)]) {
      expect(nodes.map((node) => node.label)).toEqual(['app', 'c']);
      expect(nodes[1]?.children?.map((node) => [node.label, node.collapsed, node.lazyRoot])).toEqual([
        ['develop', true, '/c/develop'],
        ['feat/x', true, '/c/feat/x'],
      ]);
    }
  });
});

describe('StatusStore.ensure', () => {
  it('loads a lazy repository once', async () => {
    let loads = 0;
    const store = new StatusStore(() => {
      loads += 1;
      return Promise.resolve(status());
    });

    store.ensure('/c/feat/x');
    store.ensure('/c/feat/x');
    await store.refreshNow('/c/feat/x');

    expect(store.get('/c/feat/x')?.status).toBeDefined();
    expect(loads).toBe(2);
    store.dispose();
  });
});
