import type { ActionHint, ActionName, StatusResult } from '@codibre/gitflow-toolkit-client';

export interface ActionDefinition {
  id: ActionName;
  command: string;
  label: string;
  /** Codicon name. */
  icon: string;
}

/** The gitflow commands offered in the Actions view and the status bar menu. */
export const ACTIONS: readonly ActionDefinition[] = [
  { id: 'startWork', command: 'gitflow.start.work', label: 'Start work branch', icon: 'git-branch' },
  { id: 'startRelease', command: 'gitflow.start.release', label: 'Start release', icon: 'rocket' },
  { id: 'startHotfix', command: 'gitflow.start.hotfix', label: 'Start hotfix', icon: 'flame' },
  { id: 'finish', command: 'gitflow.finish', label: 'Finish branch', icon: 'git-pull-request-create' },
  { id: 'sync', command: 'gitflow.sync', label: 'Sync main back', icon: 'sync' },
  { id: 'tag', command: 'gitflow.tag', label: 'Tag version', icon: 'tag' },
];

/** The CLI's advisory hint for an action; undefined when status has none. */
export function actionHint(status: StatusResult | undefined, id: ActionName): ActionHint | undefined {
  return status?.actions?.[id];
}

/** The argument every command accepts from a tree node or the status bar. */
export interface CommandTarget {
  repoRoot?: unknown;
}

export function targetRoot(target: unknown): string | undefined {
  if (typeof target === 'object' && target !== null) {
    const { repoRoot } = target as CommandTarget;
    if (typeof repoRoot === 'string') {
      return repoRoot;
    }
  }
  return undefined;
}
