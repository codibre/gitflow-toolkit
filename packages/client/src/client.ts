import { locateBash } from './bash.js';
import { type ProcessOutput, runCommand } from './exec.js';
import { type Host, nodeHost } from './host.js';
import { GitflowCommandError } from './errors.js';
import { locateCli } from './locate.js';
import { canonicalPath, canonicalStatusPaths } from './paths.js';
import type {
  CommandName,
  FinishResult,
  StartRequest,
  StartResult,
  StatusResult,
  SyncResult,
  TagResult,
  WorktreeAddOptions,
  WorktreeAddRequest,
  WorktreeAddResult,
  WorktreeListResult,
  WorktreePathResult,
  WorktreeRemoveRequest,
  WorktreeRemoveResult,
  WorktreeTarget,
} from './types.js';
import { MIN_CLI_VERSION, VersionChecker } from './version.js';

export interface GitflowClientOptions {
  /** Explicit `bin/gitflow`; tried first. */
  cliPath?: string | undefined;
  /** A copy of the CLI shipped with the caller; tried before PATH. */
  bundledCliPath?: string | undefined;
  /** bash to run the CLI with (Windows: Git for Windows' bash.exe). */
  bashPath?: string | undefined;
  /** Oldest accepted CLI; defaults to MIN_CLI_VERSION. */
  minCliVersion?: string | undefined;
  /** Default timeout of every command, in milliseconds. */
  timeoutMs?: number | undefined;
  /** Environment of the CLI (PATH is also where it is looked up); defaults to process.env. */
  env?: NodeJS.ProcessEnv | undefined;
  /** File system and platform used to locate the CLI and bash (tests). */
  host?: Host | undefined;
  /** Called after every command run (not the version check), e.g. to log it; errors it throws are ignored. */
  onCommand?: ((event: CommandEvent) => void) | undefined;
}

/** One run of `gitflow <command> --json`, successful or not. Carries no environment. */
export interface CommandEvent {
  command: CommandName;
  /** Arguments given to the CLI, `--json` included. */
  args: readonly string[];
  cwd: string;
  durationMs: number;
  /** null when the process did not exit normally (signal, timeout, abort) or could not run. */
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
  warnings: readonly string[];
  /** The error the call rejects with, if any. */
  error: Error | undefined;
}

export interface CallOptions {
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}

export interface ResolvedCli {
  cli: string;
  bash: string;
  version: string;
}

const WORK_TYPES: readonly string[] = ['feat', 'bugfix', 'chore', 'docs'];

/**
 * Runs the gitflow CLI with `--json` and returns its typed results. Every
 * flow rule stays in the CLI: arguments are passed through as given.
 */
export class GitflowClient {
  private readonly versions: VersionChecker;
  private readonly host: Host;
  private resolved: Promise<ResolvedCli> | undefined;

  constructor(private readonly options: GitflowClientOptions = {}) {
    this.host = options.host ?? { ...nodeHost, env: options.env ?? process.env };
    this.versions = new VersionChecker({ env: options.env, timeoutMs: options.timeoutMs });
  }

  /** Locates the CLI and bash and checks the CLI version; memoized once it succeeds. */
  resolve(): Promise<ResolvedCli> {
    if (this.resolved === undefined) {
      const pending = this.locate();
      pending.catch(() => {
        if (this.resolved === pending) {
          this.resolved = undefined;
        }
      });
      this.resolved = pending;
    }
    return this.resolved;
  }

  /** On Windows the path fields are in the canonical native form (see canonicalPath). */
  async status(cwd: string, options: { fetch?: boolean | undefined } & CallOptions = {}): Promise<StatusResult> {
    const status = await this.run<StatusResult>('status', options.fetch ? ['--fetch'] : [], cwd, options);
    return canonicalStatusPaths(status, this.host.platform);
  }

  start(cwd: string, request: StartRequest, options: CallOptions = {}): Promise<StartResult> {
    let args: string[];
    try {
      args = startArguments(request);
    } catch (error) {
      return Promise.reject(error);
    }
    return this.run('start', args, cwd, options);
  }

  finish(cwd: string, options: CallOptions = {}): Promise<FinishResult> {
    return this.run('finish', [], cwd, options);
  }

  sync(cwd: string, options: CallOptions = {}): Promise<SyncResult> {
    return this.run('sync', [], cwd, options);
  }

  tag(cwd: string, options: CallOptions = {}): Promise<TagResult> {
    return this.run('tag', [], cwd, options);
  }

  /** Never fetches nor changes anything. On Windows paths are canonical. */
  async worktreeList(cwd: string, options: CallOptions = {}): Promise<WorktreeListResult> {
    const result = await this.run<WorktreeListResult>('worktree list', [], cwd, options);
    if (this.host.platform !== 'win32') {
      return result;
    }
    return {
      ...result,
      layout: this.canonicalLayout(result.layout),
      worktrees: result.worktrees.map((worktree) => ({ ...worktree, path: canonicalPath(worktree.path, 'win32') })),
    };
  }

  async worktreeAdd(cwd: string, request: WorktreeAddRequest, options: WorktreeAddOptions & CallOptions = {}): Promise<WorktreeAddResult> {
    const args = worktreeAddArguments(request, options);
    const result = await this.run<WorktreeAddResult>('worktree add', args, cwd, options);
    return this.canonicalResultPath(result);
  }

  async worktreePath(cwd: string, target: WorktreeTarget, options: CallOptions = {}): Promise<WorktreePathResult> {
    return this.canonicalResultPath(await this.run<WorktreePathResult>('worktree path', [target.type, target.name], cwd, options));
  }

  async worktreeRemove(cwd: string, request: WorktreeRemoveRequest, options: CallOptions = {}): Promise<WorktreeRemoveResult> {
    const args = [request.type, request.name];
    if (request.force === true) {
      args.push('--force');
    }
    if (request.deleteBranch === true) {
      args.push('--delete-branch');
    }
    if (request.offline === true) {
      args.push('--offline');
    }
    return this.canonicalResultPath(await this.run<WorktreeRemoveResult>('worktree remove', args, cwd, options));
  }

  /** On Windows, the `path` of a worktree result in the canonical native form. */
  private canonicalResultPath<T extends { path: string }>(result: T): T {
    return this.host.platform === 'win32' ? { ...result, path: canonicalPath(result.path, 'win32') } : result;
  }

  private canonicalLayout(layout: WorktreeListResult['layout']): WorktreeListResult['layout'] {
    const canonical = { ...layout };
    for (const field of ['commonDir', 'worktreeRoot', 'containerDir'] as const) {
      const value: unknown = layout[field];
      if (typeof value === 'string') {
        canonical[field] = canonicalPath(value, 'win32');
      }
    }
    return canonical;
  }

  private async locate(): Promise<ResolvedCli> {
    const cli = locateCli(this.options, this.host);
    const bash = locateBash(this.options, this.host);
    const version = await this.versions.check(bash, cli, this.options.minCliVersion ?? MIN_CLI_VERSION);
    return { cli, bash, version };
  }

  private async run<R>(command: CommandName, args: string[], cwd: string, options: CallOptions): Promise<R> {
    const { cli, bash } = await this.resolve();
    const started = Date.now();
    let output: ProcessOutput | undefined;
    let warnings: readonly string[] = [];
    let failure: Error | undefined;
    try {
      const outcome = await runCommand<R>({
        bash,
        cli,
        command,
        args,
        cwd,
        env: this.options.env,
        timeoutMs: options.timeoutMs ?? this.options.timeoutMs,
        signal: options.signal,
        onOutput: (received) => {
          output = received;
        },
      });
      warnings = outcome.warnings;
      return outcome.result;
    } catch (error) {
      failure = error instanceof Error ? error : new Error(String(error));
      if (error instanceof GitflowCommandError) {
        warnings = error.warnings;
      }
      throw error;
    } finally {
      this.notify({
        command,
        args: [...command.split(' '), ...args, '--json'],
        cwd,
        durationMs: Date.now() - started,
        exitCode: output?.exitCode ?? null,
        signal: output?.signal ?? null,
        stderr: output?.stderr ?? '',
        warnings,
        error: failure,
      });
    }
  }

  private notify(event: CommandEvent): void {
    try {
      this.options.onCommand?.(event);
    } catch {
      // An observer (e.g. a logger) must never change the outcome of a command.
    }
  }
}

/** The arguments of `worktree add`; throws TypeError on a malformed request. */
export function worktreeAddArguments(request: WorktreeAddRequest, options: WorktreeAddOptions = {}): string[] {
  const args =
    'existing' in request && (request.type === 'release' || request.type === 'hotfix')
      ? [request.type, request.existing]
      : startArguments(request as StartRequest);
  if (options.bootstrap === false) {
    args.push('--no-bootstrap');
  }
  if (options.hooks === false) {
    args.push('--no-hooks');
  }
  if (options.trustHooks === true) {
    args.push('--trust-hooks');
  }
  return args;
}

/** The CLI arguments of a start request; throws TypeError on a malformed request. */
export function startArguments(request: StartRequest): string[] {
  const { type } = request as { type: unknown };
  if (typeof type === 'string' && WORK_TYPES.includes(type)) {
    const { name } = request as { name?: unknown };
    if (typeof name !== 'string' || name === '') {
      throw new TypeError(`start ${type} requires a branch name`);
    }
    return [type, name];
  }
  if (request.type === 'release') {
    const { bump, version } = request;
    if (version !== undefined && bump !== undefined) {
      throw new TypeError('start release takes either bump or version, not both');
    }
    if (version !== undefined) {
      return ['release', '--version', version];
    }
    return bump === 'major' ? ['release', '--major'] : ['release'];
  }
  if (request.type === 'hotfix') {
    return ['hotfix'];
  }
  throw new TypeError(`unknown start type ${JSON.stringify(type)}`);
}
