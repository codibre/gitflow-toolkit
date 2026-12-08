import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(vscode.window.createOutputChannel('Gitflow'));
}

export function deactivate(): void {
  // Everything is released through context.subscriptions.
}
