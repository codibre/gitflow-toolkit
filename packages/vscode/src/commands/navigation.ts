import { ACTIONS, targetRoot } from '../actions';
import { type CommandContext, pickRepository } from './context';

/** gitflow.openPullRequest: the last pull request or compare page of the repository. */
export function openPullRequest(context: CommandContext) {
  return async (target?: unknown): Promise<void> => {
    const repository = await pickRepository(context, target);
    if (repository === undefined) {
      return;
    }
    const url = context.pullRequests.get(repository.root);
    if (url === undefined) {
      await context.notifier.info(
        `Gitflow: no pull request was opened for ${repository.name} in this session. Run "Gitflow: Finish Branch" or "Gitflow: Sync Main Back".`,
      );
      return;
    }
    await context.opener.openExternal(url);
  };
}

/** gitflow.showActions (status bar): QuickPick of the actions, then runs the one picked. */
export function showActions(context: CommandContext, execute: (command: string, ...args: unknown[]) => Promise<unknown>) {
  return async (target?: unknown): Promise<void> => {
    const repository = await pickRepository(context, target);
    if (repository === undefined) {
      return;
    }
    const status = context.store.get(repository.root)?.status;
    const command = await context.prompter.pick(
      [
        ...ACTIONS.map((action) => {
          const hint = status?.actions?.[action.id];
          return {
            label: `$(${action.icon}) ${action.label}`,
            description: hint !== undefined && !hint.available ? (hint.reason ?? 'unavailable') : undefined,
            value: action.command,
          };
        }),
        { label: '$(link-external) Open pull request', value: 'gitflow.openPullRequest' },
        { label: '$(refresh) Refresh status', value: 'gitflow.status.refresh' },
      ],
      { title: `Gitflow: ${repository.name}`, placeholder: 'Choose an action' },
    );
    if (command !== undefined) {
      await execute(command, { repoRoot: targetRoot(target) ?? repository.root });
    }
  };
}
