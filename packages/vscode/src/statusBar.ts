import { findOwner } from './paths';
import type { Repository } from './repositories';
import type { RepositoryState } from './statusStore';
import { branchLabel } from './views/statusTree';

export interface StatusBarModel {
  text: string;
  tooltip: string;
  repoRoot: string;
}

/**
 * The status bar item for the repository of the active editor, else the
 * only repository; undefined (hidden) otherwise.
 */
export function statusBarModel(
  repositories: readonly Repository[],
  activePath: string | undefined,
  stateOf: (root: string) => RepositoryState | undefined,
  platform: NodeJS.Platform = process.platform,
): StatusBarModel | undefined {
  const owner = activePath === undefined ? undefined : findOwner(repositories, activePath, platform);
  const repository = owner ?? (repositories.length === 1 ? repositories[0] : undefined);
  if (repository === undefined) {
    return undefined;
  }
  const state = stateOf(repository.root);
  const status = state?.status;
  const prefix = repositories.length > 1 ? `${repository.name}: ` : '';
  if (status === undefined) {
    return {
      text: state?.error ? '$(warning) gitflow' : '$(sync~spin) gitflow',
      tooltip: state?.error ? `Gitflow: ${state.error.message}` : 'Gitflow: reading status…',
      repoRoot: repository.root,
    };
  }
  return {
    text: `$(git-branch) ${prefix}${status.branchType} · ${status.version?.current ?? '-'}`,
    tooltip: `Gitflow (${repository.name}): ${branchLabel(status)}${status.clean ? '' : ', uncommitted changes'}. Click for actions.`,
    repoRoot: repository.root,
  };
}
