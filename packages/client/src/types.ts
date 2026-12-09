/** The commands that print a JSON envelope with `--json`. */
export type CommandName =
  | 'status'
  | 'start'
  | 'finish'
  | 'sync'
  | 'tag'
  | 'worktree add'
  | 'worktree list'
  | 'worktree path'
  | 'worktree remove';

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
  /** CLI 0.5.0+: how the repository's worktrees are laid out. */
  layout?: WorktreeLayout;
}

/**
 * `container`: a bare repository whose directory holds the worktrees;
 * `clone`: a normal clone, worktrees in `<clone>.worktrees` by default.
 */
export interface WorktreeLayout {
  kind: 'container' | 'clone';
  commonDir: string;
  worktreeRoot: string;
  /** Registered worktrees, the main one included, the bare repository not. */
  worktreeCount: number;
  /** Container layout only. */
  containerDir?: string;
}

export interface WorktreeInfo {
  path: string;
  branch: string | null;
  branchType: BranchType;
  head: string | null;
  /** The main worktree of a clone. */
  main: boolean;
  /** Contains the directory the command ran in. */
  current: boolean;
  detached: boolean;
  /** The lock reason, or false. */
  locked: string | false;
  prunable: boolean;
  /** null when unknown (prunable). */
  dirty: boolean | null;
}

export interface WorktreeListResult {
  layout: WorktreeLayout;
  worktrees: WorktreeInfo[];
}

export type BootstrapStep = 'ran' | 'skipped' | 'untrusted' | 'failed' | 'none';

export interface WorktreeAddResult {
  branch: string;
  type: StartType;
  name: string;
  path: string;
  /** null when an existing branch was attached. */
  base: string | null;
  /** false when the worktree already existed (a resumed bootstrap). */
  created: boolean;
  bootstrap?: { submodules: BootstrapStep; repoHook: BootstrapStep; userHook: BootstrapStep };
  /** Release and hotfix only. */
  version?: string;
  pushed?: boolean;
  commit?: string;
}

export interface WorktreePathResult {
  path: string;
  registered: boolean;
}

export interface WorktreeRemoveResult {
  path: string;
  branch: string;
  branchDeleted: boolean;
}

/** A start request, or an existing release/hotfix branch to attach. */
export type WorktreeAddRequest = StartRequest | { type: 'release' | 'hotfix'; existing: string };

/** A branch by type and name (the version for release and hotfix). */
export interface WorktreeTarget {
  type: StartType;
  name: string;
}

export interface WorktreeRemoveRequest extends WorktreeTarget {
  force?: boolean | undefined;
  deleteBranch?: boolean | undefined;
  offline?: boolean | undefined;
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

export interface WorktreeAddOptions {
  /** false: --no-bootstrap. */
  bootstrap?: boolean | undefined;
  /** false: --no-hooks. */
  hooks?: boolean | undefined;
  /** true: --trust-hooks (run the repository hook this time). */
  trustHooks?: boolean | undefined;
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
