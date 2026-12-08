import * as vscode from 'vscode';
import type { TreeNode } from './node';

/** Renders TreeNode data (built by statusTree/actionsTree) in a TreeView. */
export class NodeTreeProvider implements vscode.TreeDataProvider<TreeNode>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(private readonly roots: () => TreeNode[]) {}

  refresh(): void {
    this.changed.fire();
  }

  getChildren(node?: TreeNode): TreeNode[] {
    return node === undefined ? this.roots() : (node.children ?? []);
  }

  getTreeItem(node: TreeNode): vscode.TreeItem {
    const item = new vscode.TreeItem(
      node.label,
      node.children === undefined ? vscode.TreeItemCollapsibleState.None : vscode.TreeItemCollapsibleState.Expanded,
    );
    item.id = node.id;
    if (node.description !== undefined) {
      item.description = node.description;
    }
    if (node.tooltip !== undefined) {
      item.tooltip = node.tooltip;
    }
    if (node.contextValue !== undefined) {
      item.contextValue = node.contextValue;
    }
    if (node.icon !== undefined) {
      item.iconPath = new vscode.ThemeIcon(node.icon, node.dimmed ? new vscode.ThemeColor('disabledForeground') : undefined);
    }
    if (node.command !== undefined) {
      item.command = { command: node.command.id, title: node.command.title, arguments: node.command.arguments };
    }
    return item;
  }

  dispose(): void {
    this.changed.dispose();
  }
}
