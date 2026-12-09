import type { StatusResult } from '@codibre/gitflow-toolkit-client';
import type { CliSource } from '../bundledCli';
import type { Repository } from '../repositories';
import type { RepositoryState } from '../statusStore';
import { withContainers } from './containers';
import { REPOSITORY_CONTEXT, type TreeNode } from './node';

const NONE = '-';

/** The CLI the client resolved, when known. */
export interface CliInfo {
  source: CliSource;
  path: string;
}

/** The "Status" view: one root per repository with its `status` fields. */
export function statusTree(
  repositories: readonly Repository[],
  stateOf: (root: string) => RepositoryState | undefined,
  cli?: CliInfo,
): TreeNode[] {
  return withContainers('status', repositories, (repository) => {
    const state = stateOf(repository.root);
    const id = `status:${repository.root}`;
    const children = statusChildren(id, repository.root, state, cli);
    return {
      id,
      label: repository.name,
      description: state?.status ? branchLabel(state.status) : undefined,
      tooltip: repository.root,
      icon: 'repo',
      repoRoot: repository.root,
      contextValue: REPOSITORY_CONTEXT,
      children,
    };
  });
}

function statusChildren(parent: string, repoRoot: string, state: RepositoryState | undefined, cli: CliInfo | undefined): TreeNode[] {
  const nodes: Omit<TreeNode, 'id' | 'repoRoot'>[] = [];
  if (state?.error) {
    nodes.push({ label: 'Status failed', description: state.error.message, tooltip: state.error.message, icon: 'error' });
  }
  const status = state?.status;
  if (status === undefined) {
    if (!state?.error) {
      nodes.push({ label: 'Loading…', icon: 'loading~spin' });
    }
  } else {
    nodes.push(...statusFields(status, cli));
  }
  return nodes.map((node, index) => ({ ...node, id: `${parent}/${index}`, repoRoot }));
}

function statusFields(status: StatusResult, cli: CliInfo | undefined): Omit<TreeNode, 'id' | 'repoRoot'>[] {
  const nodes: Omit<TreeNode, 'id' | 'repoRoot'>[] = [
    { label: 'Branch', description: branchLabel(status), icon: status.branch === null ? 'debug-disconnect' : 'git-branch' },
  ];
  if (status.operation !== null) {
    nodes.push({ label: 'In progress', description: status.operation, icon: 'warning' });
  }
  nodes.push(
    { label: 'Working tree', description: status.clean ? 'clean' : 'uncommitted changes', icon: status.clean ? 'check' : 'diff' },
    status.version === null
      ? { label: 'Version', description: NONE, tooltip: 'No version file found', icon: 'versions' }
      : {
          label: 'Version',
          description: status.version.current,
          tooltip: `${status.version.file} (${status.version.adapter} adapter)`,
          icon: 'versions',
        },
    { label: 'Next release', description: status.next.release ?? NONE, icon: 'rocket' },
    { label: 'Next major release', description: status.next.majorRelease ?? NONE, icon: 'rocket' },
    { label: 'Next hotfix', description: status.next.hotfix ?? NONE, icon: 'flame' },
    { label: 'Open release', description: status.openRelease ?? 'none', icon: 'git-pull-request' },
    {
      label: 'Open hotfixes',
      description: status.openHotfixes.length === 0 ? 'none' : status.openHotfixes.join(', '),
      icon: 'git-pull-request',
    },
    status.remote === null
      ? { label: 'Remote', description: 'none', icon: 'cloud' }
      : {
          label: 'Remote',
          description: status.remote.name,
          tooltip: status.remote.webUrl ?? status.remote.url ?? undefined,
          icon: 'cloud',
        },
    { label: 'GitHub CLI', description: ghLabel(status.gh), icon: 'github' },
    cli === undefined
      ? { label: 'gitflow CLI', description: status.cliVersion, icon: 'terminal' }
      : { label: 'gitflow CLI', description: `${status.cliVersion} (${cli.source})`, tooltip: cli.path, icon: 'terminal' },
  );
  return nodes;
}

export function branchLabel(status: StatusResult): string {
  if (status.branch === null) {
    return 'detached HEAD';
  }
  return `${status.branch} (${status.branchType})`;
}

function ghLabel(gh: StatusResult['gh']): string {
  if (!gh.installed) {
    return 'not installed';
  }
  return gh.authenticated ? 'authenticated' : 'not authenticated';
}
