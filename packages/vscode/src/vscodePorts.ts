import * as vscode from 'vscode';
import { isWebUrl } from './messages';
import type { Notifier, Opener, ProgressReporter, Prompter } from './ports';

export const vscodePrompter: Prompter = {
  async pick(items, options) {
    const picked = await vscode.window.showQuickPick(
      items.map((item): vscode.QuickPickItem & { value: typeof item.value } => ({
        ...withoutUndefined({ label: item.label, description: item.description, detail: item.detail }),
        value: item.value,
      })),
      withoutUndefined({ title: options.title, placeHolder: options.placeholder, ignoreFocusOut: true }),
    );
    return picked?.value;
  },
  input(options) {
    return Promise.resolve(
      vscode.window.showInputBox(
        withoutUndefined({
          title: options.title,
          prompt: options.prompt,
          placeHolder: options.placeholder,
          value: options.value,
          ignoreFocusOut: true,
          validateInput: (value: string) => options.validate(value) ?? null,
        }),
      ),
    );
  },
  async confirm(message, detail, action) {
    return (await vscode.window.showWarningMessage(message, { modal: true, detail }, action)) === action;
  },
};

export const vscodeNotifier: Notifier = {
  info: (message, ...actions) => Promise.resolve(vscode.window.showInformationMessage(message, ...actions)),
  warn: (message, ...actions) => Promise.resolve(vscode.window.showWarningMessage(message, ...actions)),
  error: (message, ...actions) => Promise.resolve(vscode.window.showErrorMessage(message, ...actions)),
};

export const vscodeOpener: Opener = {
  async openExternal(url) {
    // URLs come from the CLI (gh output, remote URL): open web pages only.
    return isWebUrl(url) ? vscode.env.openExternal(vscode.Uri.parse(url, true)) : false;
  },
  async openSettings(setting) {
    await vscode.commands.executeCommand('workbench.action.openSettings', setting);
  },
};

export const vscodeProgress: ProgressReporter = {
  run(title, task) {
    return Promise.resolve(
      vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, (_progress, token) => {
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        return task(controller.signal);
      }),
    );
  },
};

type WithoutUndefined<T> = { [K in keyof T as undefined extends T[K] ? never : K]: T[K] } & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
};

/** Drops undefined properties: the vscode option types do not accept them. */
function withoutUndefined<T extends object>(object: T): WithoutUndefined<T> {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined)) as WithoutUndefined<T>;
}
