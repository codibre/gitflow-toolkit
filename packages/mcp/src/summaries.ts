import type { FinishResult, PullRequestRef, StartResult, StatusResult, SyncResult, TagResult } from '@codibre/gitflow-toolkit-client';

// One-line summaries of the CLI results for the assistant; the structured
// content carries the full result.

export function statusSummary(status: StatusResult): string {
  const where = status.branch === null ? 'Detached HEAD' : `On ${status.branch} (${status.branchType})`;
  const version = status.version === null ? 'no version file found' : `version ${status.version.current}`;
  const tree = status.clean ? 'working tree clean' : 'uncommitted changes';
  const operation = status.operation === null ? '' : ` A ${status.operation} is in progress.`;
  const next = `Next release ${known(status.next.release)} (major ${known(status.next.majorRelease)}), next hotfix ${known(status.next.hotfix)}.`;
  const release = status.openRelease === null ? 'No open release.' : `Open release: ${status.openRelease}.`;
  const hotfixes = status.openHotfixes.length === 0 ? '' : ` Open hotfixes: ${status.openHotfixes.join(', ')}.`;
  return `${where}, ${version}, ${tree}.${operation} ${next} ${release}${hotfixes}`;
}

export function startSummary(result: StartResult): string {
  const version = result.version === undefined ? '' : ` (version ${result.version})`;
  const pushed = result.pushed ? ' and pushed it' : ' (not pushed)';
  return `Started ${result.branch}${version} from ${result.base}${pushed}.`;
}

export function finishSummary(result: FinishResult): string {
  const pushed = result.pushed ? `Pushed ${result.head}. ` : '';
  return `${pushed}${pullRequestSentence(result.pullRequest, result.compareUrl, result.head, result.base)} Merge it with ${result.mergeMethod}.`;
}

export function syncSummary(result: SyncResult): string {
  if (result.upToDate) {
    return `Nothing to sync: ${result.base} already contains ${result.head}.`;
  }
  return `${pullRequestSentence(result.pullRequest, result.compareUrl, result.head, result.base)} Merge it with a merge commit.`;
}

export function tagSummary(result: TagResult): string {
  if (result.created) {
    return `Created tag ${result.tag} on ${result.commit.slice(0, 7)}${result.pushed ? ' and pushed it' : ''}.`;
  }
  return result.pushed ? `Tag ${result.tag} already existed; pushed it.` : `Tag ${result.tag} already exists on the remote; nothing to do.`;
}

function pullRequestSentence(pullRequest: PullRequestRef | null, compareUrl: string | null, head: string, base: string): string {
  if (pullRequest !== null) {
    return pullRequest.state === 'created'
      ? `Opened the pull request ${head} → ${base}: ${pullRequest.url}.`
      : `The pull request ${head} → ${base} is already open: ${pullRequest.url}.`;
  }
  if (compareUrl !== null) {
    return `Create the pull request ${head} → ${base}: ${compareUrl}.`;
  }
  return `Open a pull request ${head} → ${base} on the Git host.`;
}

function known(value: string | null): string {
  return value ?? 'unknown';
}
