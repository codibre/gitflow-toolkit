import { describe, expect, it } from 'vitest';
import type { Repository } from '../../src/repositories';
import type { RepositoryState } from '../../src/statusStore';
import { actionsTree } from '../../src/views/actionsTree';
import type { TreeNode } from '../../src/views/node';
import { statusTree } from '../../src/views/statusTree';
import { status } from './fixtures';

const app: Repository = { root: '/work/app', name: 'app', folders: ['/work/app'] };
const lib: Repository = { root: '/work/lib', name: 'lib', folders: ['/work/lib'] };

function states(entries: Record<string, RepositoryState>): (root: string) => RepositoryState | undefined {
  return (root) => entries[root];
}

/** label: description of each child, for compact assertions. */
function rows(node: TreeNode | undefined): string[] {
  return (node?.children ?? []).map((child) => `${child.label}: ${child.description ?? ''}`);
}

describe('statusTree', () => {
  it('shows a feat branch', () => {
    const [root] = statusTree([app], states({ '/work/app': { status: status(), error: undefined } }));

    expect(root).toMatchObject({ label: 'app', description: 'feat/login (feat)', repoRoot: '/work/app', contextValue: 'gitflow.repository' });
    expect(rows(root)).toMatchSnapshot();
  });

  it('shows a release branch with the open release', () => {
    const release = status({ branch: 'release/1.5.0', branchType: 'release', openRelease: 'release/1.5.0', openHotfixes: ['hotfix/1.4.3'] });

    const [root] = statusTree([app], states({ '/work/app': { status: release, error: undefined } }));

    expect(rows(root)).toContain('Open release: release/1.5.0');
    expect(rows(root)).toContain('Open hotfixes: hotfix/1.4.3');
  });

  it('shows a detached HEAD and an operation in progress', () => {
    const detached = status({ branch: null, branchType: 'detached', operation: 'rebase', clean: false });

    const [root] = statusTree([app], states({ '/work/app': { status: detached, error: undefined } }));

    expect(root?.description).toBe('detached HEAD');
    expect(rows(root).slice(0, 3)).toEqual(['Branch: detached HEAD', 'In progress: rebase', 'Working tree: uncommitted changes']);
  });

  it('renders missing values as -', () => {
    const bare = status({
      version: null,
      next: { release: null, majorRelease: null, hotfix: null },
      remote: null,
      gh: { installed: false, authenticated: false },
    });

    const [root] = statusTree([app], states({ '/work/app': { status: bare, error: undefined } }));

    expect(rows(root)).toEqual(expect.arrayContaining(['Version: -', 'Next release: -', 'Remote: none', 'GitHub CLI: not installed']));
  });

  it('shows where the CLI comes from', () => {
    const cli = { source: 'bundled' as const, path: '/ext/cli/bin/gitflow' };

    const [root] = statusTree([app], states({ '/work/app': { status: status(), error: undefined } }), cli);

    expect(root?.children?.find((child) => child.label === 'gitflow CLI')).toMatchObject({
      description: '0.4.0 (bundled)',
      tooltip: '/ext/cli/bin/gitflow',
    });
  });

  it('shows one root per repository, loading and failed states included', () => {
    const tree = statusTree(
      [app, lib],
      states({ '/work/lib': { status: undefined, error: new Error('not inside a git work tree') } }),
    );

    expect(tree.map((node) => node.label)).toEqual(['app', 'lib']);
    expect(rows(tree[0])).toEqual(['Loading…: ']);
    expect(rows(tree[1])).toEqual(['Status failed: not inside a git work tree']);
    expect(new Set(tree.flatMap((node) => [node.id, ...(node.children ?? []).map((child) => child.id)])).size).toBe(4);
  });
});

describe('actionsTree', () => {
  it('lists every action with its command and repository argument', () => {
    const [root] = actionsTree([app], states({ '/work/app': { status: status(), error: undefined } }));

    expect(root?.children?.map((child) => child.command?.id)).toEqual([
      'gitflow.start.work',
      'gitflow.start.release',
      'gitflow.start.hotfix',
      'gitflow.finish',
      'gitflow.sync',
      'gitflow.tag',
    ]);
    expect(root?.children?.[0]?.command?.arguments).toEqual([{ repoRoot: '/work/app' }]);
  });

  it('dims an unavailable action, shows its reason and still runs it', () => {
    const [root] = actionsTree([app], states({ '/work/app': { status: status(), error: undefined } }));
    const release = root?.children?.find((child) => child.label === 'Start release');

    expect(release).toMatchObject({
      description: 'unavailable',
      tooltip: "run 'gitflow start release' from develop",
      dimmed: true,
      command: { id: 'gitflow.start.release' },
    });
  });

  it('enables every action when status has no hints', () => {
    const withoutHints = status();
    delete withoutHints.actions;

    const [root] = actionsTree([app, lib], states({ '/work/app': { status: withoutHints, error: undefined } }));

    expect(root?.children?.every((child) => child.dimmed === false)).toBe(true);
  });

  it('shows one root per repository', () => {
    expect(actionsTree([app, lib], states({})).map((node) => node.repoRoot)).toEqual(['/work/app', '/work/lib']);
  });
});
