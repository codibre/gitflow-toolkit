/** A tree item as plain data; the vscode adapter turns it into a TreeItem. */
export interface TreeNode {
  id: string;
  label: string;
  description?: string | undefined;
  tooltip?: string | undefined;
  /** Codicon name. */
  icon?: string | undefined;
  /** Renders the item as unavailable (dimmed icon). */
  dimmed?: boolean | undefined;
  /** Repository the node belongs to; passed to commands run from it. */
  repoRoot?: string | undefined;
  contextValue?: string | undefined;
  command?: { id: string; title: string; arguments: unknown[] } | undefined;
  children?: TreeNode[] | undefined;
}

export const REPOSITORY_CONTEXT = 'gitflow.repository';
