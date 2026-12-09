import type { CommandEvent, GitflowClientOptions } from '@codibre/gitflow-toolkit-client';

export interface Settings {
  cliPath: string | undefined;
  bashPath: string | undefined;
  statusFetch: boolean;
  timeoutSeconds: number;
  /** What to do with a worktree the extension created. */
  worktreeOpenAfterCreate: OpenAfterCreate;
}

export type OpenAfterCreate = 'ask' | 'newWindow' | 'addToWorkspace' | 'none';
const OPEN_AFTER_CREATE: readonly OpenAfterCreate[] = ['ask', 'newWindow', 'addToWorkspace', 'none'];

/** Status runs on every git change, so it gets a shorter timeout. */
const STATUS_TIMEOUT_SECONDS = 30;
const DEFAULT_TIMEOUT_SECONDS = 120;
const MIN_TIMEOUT_SECONDS = 5;

/** Reads `gitflow.*`; `get` is `workspace.getConfiguration('gitflow').get`. */
export function readSettings(get: (key: string) => unknown): Settings {
  const timeout = get('timeoutSeconds');
  return {
    cliPath: nonEmpty(get('cliPath')),
    bashPath: nonEmpty(get('bashPath')),
    statusFetch: get('statusFetch') === true,
    timeoutSeconds:
      typeof timeout === 'number' && Number.isFinite(timeout) ? Math.max(timeout, MIN_TIMEOUT_SECONDS) : DEFAULT_TIMEOUT_SECONDS,
    worktreeOpenAfterCreate: openAfterCreate(get('worktree.openAfterCreate')),
  };
}

export function statusTimeoutMs(settings: Settings): number {
  return Math.min(settings.timeoutSeconds, STATUS_TIMEOUT_SECONDS) * 1000;
}

export interface ClientContext {
  minCliVersion: string | undefined;
  /** The CLI shipped in the extension package; used when `cliPath` is not set. */
  bundledCliPath: string | undefined;
  env: NodeJS.ProcessEnv;
  onCommand: (event: CommandEvent) => void;
}

export function clientOptions(settings: Settings, context: ClientContext): GitflowClientOptions {
  return {
    cliPath: settings.cliPath,
    bundledCliPath: context.bundledCliPath,
    bashPath: settings.bashPath,
    minCliVersion: context.minCliVersion,
    timeoutMs: settings.timeoutSeconds * 1000,
    // Status refreshes must not rewrite the index: that would change the
    // files the extension watches and refresh again, forever.
    env: { ...context.env, GIT_OPTIONAL_LOCKS: '0' },
    onCommand: context.onCommand,
  };
}

function openAfterCreate(value: unknown): OpenAfterCreate {
  return OPEN_AFTER_CREATE.find((option) => option === value) ?? 'ask';
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}
