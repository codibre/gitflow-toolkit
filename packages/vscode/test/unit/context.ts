import type { StatusResult } from '@codibre/gitflow-toolkit-client';
import { type Mock, vi } from 'vitest';
import type { CommandContext } from '../../src/commands/context';
import { RepositoryLock } from '../../src/lock';
import type { GitflowApi } from '../../src/ports';
import type { Repository } from '../../src/repositories';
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
  refreshed: string[];
}

export function testContext(options: { repositories?: Repository[]; status?: StatusResult | undefined } = {}): TestContext {
  const repositories = options.repositories ?? [APP];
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
    },
    registry: {
      list: () => repositories,
      find: (root) => repositories.find((repository) => repository.root === root),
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
    refreshed,
  };
}
