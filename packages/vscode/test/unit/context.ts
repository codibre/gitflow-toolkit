import type { StatusResult } from '@codibre/gitflow-toolkit-client';
import { type Mock, vi } from 'vitest';
import type { CommandContext } from '../../src/commands/context';
import { RepositoryLock } from '../../src/lock';
import type { GitflowApi, WorkspaceFolders } from '../../src/ports';
import type { Repository, WorktreeGroup } from '../../src/repositories';
import type { OpenAfterCreate } from '../../src/settings';
import { SetupErrorReporter } from '../../src/setupErrors';
import { FakeNotifier, type FakeOpener, type FakeOutput, FakePrompter, fakeOpener, fakeOutput, immediateProgress } from './fakes';
import { status as statusFixture } from './fixtures';

export const APP: Repository = { root: '/work/app', name: 'app', folders: ['/work/app'] };
export const LIB: Repository = { root: '/work/lib', name: 'lib', folders: ['/work/lib'] };

export type FakeGitflow = { [K in keyof GitflowApi]: Mock<GitflowApi[K]> };

export interface TestContext extends CommandContext {
  gitflow: FakeGitflow;
  prompter: FakePrompter;
  notifier: FakeNotifier;
  opener: FakeOpener;
  output: FakeOutput;
  workspace: FakeWorkspace;
  refreshed: string[];
  openAfterCreateSetting: { value: OpenAfterCreate };
  worktreeRefreshes: { count: number };
}

export interface FakeWorkspace extends WorkspaceFolders {
  folders: string[];
  openInNewWindow: Mock<WorkspaceFolders['openInNewWindow']>;
  addToWorkspace: Mock<WorkspaceFolders['addToWorkspace']>;
  reveal: Mock<WorkspaceFolders['reveal']>;
}

export function testContext(
  options: { repositories?: Repository[]; status?: StatusResult | undefined; groups?: WorktreeGroup[] } = {},
): TestContext {
  const repositories = options.repositories ?? [APP];
  const groups = options.groups ?? [];
  const openAfterCreate: { value: OpenAfterCreate } = { value: 'ask' };
  const worktreeRefreshes = { count: 0 };
  const workspace: FakeWorkspace = {
    folders: ['/work/app'],
    openInNewWindow: vi.fn<WorkspaceFolders['openInNewWindow']>(() => Promise.resolve()),
    addToWorkspace: vi.fn<WorkspaceFolders['addToWorkspace']>(() => Promise.resolve()),
    reveal: vi.fn<WorkspaceFolders['reveal']>(() => Promise.resolve()),
    current: () => workspace.folders,
  };
  const cached = 'status' in options ? options.status : statusFixture();
  const notifier = new FakeNotifier();
  const opener = fakeOpener();
  const refreshed: string[] = [];
  return {
    gitflow: {
      status: vi.fn<GitflowApi['status']>(() => Promise.resolve(statusFixture())),
      start: vi.fn<GitflowApi['start']>(() =>
        Promise.resolve({ branch: 'feat/x', type: 'feat' as const, base: 'origin/develop', pushed: false }),
      ),
      finish: vi.fn<GitflowApi['finish']>(() =>
        Promise.resolve({
          base: 'develop',
          head: 'feat/login',
          pushed: true,
          pullRequest: { url: 'https://github.com/o/app/pull/7', state: 'created' as const },
          compareUrl: null,
          mergeMethod: 'rebase' as const,
        }),
      ),
      sync: vi.fn<GitflowApi['sync']>(() =>
        Promise.resolve({ base: 'develop', head: 'main', upToDate: true, pullRequest: null, compareUrl: null, mergeMethod: 'merge' as const }),
      ),
      tag: vi.fn<GitflowApi['tag']>(() =>
        Promise.resolve({ tag: 'v1.4.2', version: '1.4.2', commit: 'abcdef0123', created: true, pushed: true }),
      ),
      worktreeList: vi.fn<GitflowApi['worktreeList']>(() =>
        Promise.resolve({ layout: { kind: 'container' as const, commonDir: '/c/.bare', worktreeRoot: '/c', worktreeCount: 1, containerDir: '/c' }, worktrees: [] }),
      ),
      worktreeAdd: vi.fn<GitflowApi['worktreeAdd']>(() =>
        Promise.resolve({
          branch: 'feat/x',
          type: 'feat' as const,
          name: 'x',
          path: '/c/feat/x',
          base: 'origin/develop',
          created: true,
          bootstrap: { submodules: 'none' as const, repoHook: 'none' as const, userHook: 'none' as const },
        }),
      ),
      worktreeRemove: vi.fn<GitflowApi['worktreeRemove']>(() => Promise.resolve({ path: '/c/feat/x', branch: 'feat/x', branchDeleted: false })),
    },
    registry: {
      list: () => repositories,
      find: (root) => repositories.find((repository) => repository.root === root),
      groups: () => groups,
      group: (key) => groups.find((group) => group.key === key),
    },
    store: {
      get: (root) => (cached !== undefined && repositories.some((repository) => repository.root === root) ? { status: cached, error: undefined } : undefined),
      refresh: (root) => {
        refreshed.push(root);
      },
    },
    lock: new RepositoryLock(),
    prompter: new FakePrompter(),
    notifier,
    opener,
    progress: immediateProgress,
    output: fakeOutput(),
    setup: new SetupErrorReporter(notifier, opener),
    pullRequests: new Map(),
    workspace,
    openAfterCreate: () => openAfterCreate.value,
    refreshWorktrees: () => {
      worktreeRefreshes.count += 1;
    },
    refreshed,
    openAfterCreateSetting: openAfterCreate,
    worktreeRefreshes,
  };
}
