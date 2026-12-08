import { describe, expect, it } from 'vitest';
import type { Repository } from '../../src/repositories';
import type { RepositoryState } from '../../src/statusStore';
import { statusBarModel } from '../../src/statusBar';
import { status } from './fixtures';

const app: Repository = { root: '/work/app', name: 'app', folders: ['/work/app'] };
const lib: Repository = { root: '/work/lib', name: 'lib', folders: ['/work/lib'] };

const states: Record<string, RepositoryState> = {
  '/work/app': { status: status(), error: undefined },
  '/work/lib': { status: status({ repoRoot: '/work/lib', branch: 'develop', branchType: 'develop', version: null }), error: undefined },
};
const stateOf = (root: string): RepositoryState | undefined => states[root];

describe('statusBarModel', () => {
  it('is hidden without repositories', () => {
    expect(statusBarModel([], '/work/app/a.ts', stateOf, 'linux')).toBeUndefined();
  });

  it('shows the only repository without an active editor', () => {
    expect(statusBarModel([app], undefined, stateOf, 'linux')).toEqual({
      text: '$(git-branch) feat · 1.4.2',
      tooltip: 'Gitflow (app): feat/login (feat). Click for actions.',
      repoRoot: '/work/app',
    });
  });

  it('follows the active editor across repositories', () => {
    expect(statusBarModel([app, lib], '/work/app/src/a.ts', stateOf, 'linux')?.text).toBe('$(git-branch) app: feat · 1.4.2');
    expect(statusBarModel([app, lib], '/work/lib/README.md', stateOf, 'linux')?.text).toBe('$(git-branch) lib: develop · -');
    expect(statusBarModel([app, lib], '/elsewhere/a.ts', stateOf, 'linux')).toBeUndefined();
  });

  it('shows loading and failure states', () => {
    expect(statusBarModel([app], undefined, () => undefined, 'linux')?.text).toBe('$(sync~spin) gitflow');
    expect(statusBarModel([app], undefined, () => ({ status: undefined, error: new Error('boom') }), 'linux')).toMatchObject({
      text: '$(warning) gitflow',
      tooltip: 'Gitflow: boom',
    });
  });
});
