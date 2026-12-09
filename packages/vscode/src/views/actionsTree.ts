import { ACTIONS, actionHint } from '../actions';
import type { Repository } from '../repositories';
import type { RepositoryState } from '../statusStore';
import { withContainers } from './containers';
import { REPOSITORY_CONTEXT, type TreeNode } from './node';

/**
 * The "Actions" view: one item per command under each repository. An
 * unavailable action is dimmed with the CLI's reason as tooltip but still
 * runs on click: the CLI decides.
 */
export function actionsTree(
  repositories: readonly Repository[],
  stateOf: (root: string) => RepositoryState | undefined,
): TreeNode[] {
  return withContainers('actions', repositories, (repository) => {
    const status = stateOf(repository.root)?.status;
    const id = `actions:${repository.root}`;
    return {
      id,
      label: repository.name,
      tooltip: repository.root,
      icon: 'repo',
      repoRoot: repository.root,
      contextValue: REPOSITORY_CONTEXT,
      children: ACTIONS.map((action) => {
        const hint = actionHint(status, action.id);
        const unavailable = hint !== undefined && !hint.available;
        return {
          id: `${id}/${action.id}`,
          label: action.label,
          description: unavailable ? 'unavailable' : undefined,
          tooltip: unavailable ? (hint.reason ?? 'Not available now') : undefined,
          icon: action.icon,
          dimmed: unavailable,
          repoRoot: repository.root,
          command: { id: action.command, title: action.label, arguments: [{ repoRoot: repository.root }] },
        };
      }),
    };
  });
}
