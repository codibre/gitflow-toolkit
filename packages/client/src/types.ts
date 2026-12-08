/** The commands that print a JSON envelope with `--json`. */
export type CommandName = 'status' | 'start' | 'finish' | 'sync' | 'tag';

/** Schema versions this client understands. */
export const SUPPORTED_SCHEMA_VERSIONS: readonly number[] = [1];

/**
 * The document printed by `gitflow <command> --json` (schema version 1).
 * Within a schema version fields may be added, never removed or retyped.
 */
export interface GitflowEnvelope<R extends object = Record<string, unknown>> {
  schemaVersion: 1;
  command: CommandName;
  ok: boolean;
  exitCode: number;
  /** Always an object; on failure it holds the fields known at that point. */
  result: R | Partial<R>;
  warnings: string[];
  error: { message: string } | null;
}

export type WorkBranchType = 'feat' | 'bugfix' | 'chore' | 'docs';
export type StartType = WorkBranchType | 'release' | 'hotfix';
export type BranchType = StartType | 'main' | 'develop' | 'other' | 'detached';
export type Operation = 'rebase' | 'merge' | 'cherry-pick' | 'revert' | 'bisect';
export type VersionAdapter = 'node' | 'python' | 'text';
export type ActionName = 'startWork' | 'startRelease' | 'startHotfix' | 'finish' | 'sync' | 'tag';

/** Advisory: the command checks again when it runs. */
export interface ActionHint {
  available: boolean;
  reason: string | null;
}

export interface StatusResult {
  cliVersion: string;
  repoRoot: string;
  gitDir: string;
  gitCommonDir: string;
  branch: string | null;
  branchType: BranchType;
  operation: Operation | null;
  clean: boolean;
  config: { mainBranch: string; developBranch: string; remote: string; tagPrefix: string };
  version: { current: string; file: string; adapter: VersionAdapter } | null;
  openRelease: string | null;
  openHotfixes: string[];
  next: { release: string | null; majorRelease: string | null; hotfix: string | null };
  remote: { name: string; url: string | null; webUrl: string | null } | null;
  gh: { installed: boolean; authenticated: boolean };
  actions?: Record<ActionName, ActionHint>;
}

export interface PullRequestRef {
  url: string;
  state: 'created' | 'existing';
}

export interface StartResult {
  branch: string;
  type: StartType;
  /** Remote-tracking ref the branch starts from, e.g. `origin/develop`. */
  base: string;
  pushed: boolean;
  /** Release and hotfix only. */
  version?: string;
  /** Release and hotfix only: the version bump commit. */
  commit?: string;
}

export interface FinishResult {
  base: string;
  head: string;
  pushed: boolean;
  pullRequest: PullRequestRef | null;
  compareUrl: string | null;
  mergeMethod: 'merge' | 'rebase';
}

export interface SyncResult {
  base: string;
  head: string;
  upToDate: boolean;
  pullRequest: PullRequestRef | null;
  compareUrl: string | null;
  mergeMethod: 'merge';
}

export interface TagResult {
  tag: string;
  version: string;
  commit: string;
  created: boolean;
  pushed: boolean;
}

export type StartRequest =
  | { type: WorkBranchType; name: string }
  | { type: 'release'; bump?: 'minor' | 'major'; version?: string }
  | { type: 'hotfix' };

/**
 * Names accepted for work branches. A UX helper only: the CLI is the
 * authority and validates the name again.
 */
export const WORK_BRANCH_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
