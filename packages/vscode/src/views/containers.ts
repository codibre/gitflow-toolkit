import type { Repository } from '../repositories';
import { CONTAINER_CONTEXT, type TreeNode } from './node';

/**
 * Builds one node per repository, putting the repositories found through a
 * container folder under a node for that container (WT-EXT-04). A lazy
 * repository is shown collapsed and loads its status when expanded.
 */
export function withContainers(view: string, repositories: readonly Repository[], build: (repository: Repository) => TreeNode): TreeNode[] {
  const nodes: TreeNode[] = [];
  const containers = new Map<string, TreeNode & { children: TreeNode[] }>();
  for (const repository of repositories) {
    const built = build(repository);
    const node = repository.lazy === true ? { ...built, collapsed: true, lazyRoot: repository.root } : built;
    if (repository.container === undefined) {
      nodes.push(node);
      continue;
    }
    let container = containers.get(repository.container);
    if (container === undefined) {
      container = {
        id: `${view}:container:${repository.container}`,
        label: baseName(repository.container),
        description: 'worktrees',
        tooltip: repository.container,
        icon: 'folder-library',
        contextValue: CONTAINER_CONTEXT,
        children: [],
      };
      containers.set(repository.container, container);
      nodes.push(container);
    }
    const prefix = `${container.label}: `;
    container.children.push(node.label.startsWith(prefix) ? { ...node, label: node.label.slice(prefix.length) } : node);
  }
  return nodes;
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]+/).filter((part) => part !== '');
  return parts[parts.length - 1] ?? path;
}
