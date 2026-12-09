import {
  CliAbortedError,
  CliProtocolError,
  CliTimeoutError,
  type FinishResult,
  GitflowCommandError,
  type PullRequestRef,
  type StartResult,
  type SyncResult,
  type TagResult,
  type WorktreeAddResult,
} from '@codibre/gitflow-toolkit-client';
import { RepositoryBusyError } from './lock';

/** What to tell the user after a command succeeded. */
export interface Outcome {
  message: string;
  /** Pull request (preferred) or compare page to offer with "Open Pull Request". */
  url?: string | undefined;
}

export function startOutcome(result: StartResult): Outcome {
  const version = result.version === undefined ? '' : ` (version ${result.version})`;
  const pushed = result.pushed ? ' and pushed it' : '';
  return { message: `Started ${result.branch}${version} from ${result.base}${pushed}.` };
}

export function worktreeOutcome(result: WorktreeAddResult): Outcome {
  if (!result.created) {
    return { message: `The worktree of ${result.branch} is ready at ${result.path}.` };
  }
  const version = result.version === undefined ? '' : ` (version ${result.version})`;
  const from = result.base === null ? '' : ` from ${result.base}`;
  const pushed = result.pushed === true ? ', pushed it,' : '';
  return { message: `Created ${result.branch}${version}${from}${pushed} in a new worktree at ${result.path}.` };
}

export function finishOutcome(result: FinishResult): Outcome {
  const pushed = result.pushed ? `Pushed ${result.head}. ` : '';
  return {
    message: `${pushed}${pullRequestSentence(result.pullRequest, result.compareUrl, result.head, result.base)} Merge it with ${result.mergeMethod}.`,
    url: pullRequestUrl(result),
  };
}

export function syncOutcome(result: SyncResult): Outcome {
  if (result.upToDate) {
    return { message: `Nothing to sync: ${result.base} already contains ${result.head}.` };
  }
  return {
    message: `${pullRequestSentence(result.pullRequest, result.compareUrl, result.head, result.base)} Merge it with a merge commit.`,
    url: pullRequestUrl(result),
  };
}

export function tagOutcome(result: TagResult): Outcome {
  if (result.created) {
    return { message: `Created tag ${result.tag} on ${shortCommit(result.commit)}${result.pushed ? ' and pushed it' : ''}.` };
  }
  return {
    message: result.pushed ? `Tag ${result.tag} already existed; pushed it.` : `Tag ${result.tag} already exists on the remote; nothing to do.`,
  };
}

/** The pull request URL, else the compare page, else undefined. */
export function pullRequestUrl(result: { pullRequest: PullRequestRef | null; compareUrl: string | null }): string | undefined {
  return result.pullRequest?.url ?? result.compareUrl ?? undefined;
}

function pullRequestSentence(pullRequest: PullRequestRef | null, compareUrl: string | null, head: string, base: string): string {
  if (pullRequest !== null) {
    return pullRequest.state === 'created'
      ? `Opened the pull request ${head} → ${base}.`
      : `The pull request ${head} → ${base} is already open.`;
  }
  if (compareUrl !== null) {
    return `Open the compare page to create the pull request ${head} → ${base}.`;
  }
  return `Open a pull request ${head} → ${base} on your Git host.`;
}

function shortCommit(commit: string): string {
  return commit.slice(0, 7);
}

/** The message shown when a command fails; the CLI's own text when it has one. */
export function failureMessage(error: unknown): string {
  if (error instanceof GitflowCommandError) {
    const pushed = error.result.pushed === true ? ' The branch was pushed, but the command did not complete.' : '';
    return `gitflow ${error.command} failed: ${error.message}${pushed}`;
  }
  if (error instanceof RepositoryBusyError) {
    return `A gitflow command is already running for ${error.root}.`;
  }
  if (error instanceof CliProtocolError) {
    return 'The gitflow CLI returned an unexpected response; see the output for details.';
  }
  if (error instanceof CliTimeoutError || error instanceof CliAbortedError) {
    return `${capitalize(error.message)}.`;
  }
  return error instanceof Error ? error.message : String(error);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** True for http(s) URLs, the only ones the extension opens. */
export function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}
