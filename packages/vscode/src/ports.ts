import type {
  CallOptions,
  FinishResult,
  StartRequest,
  StartResult,
  StatusResult,
  SyncResult,
  TagResult,
} from '@codibre/gitflow-toolkit-client';

/** The part of GitflowClient the extension uses; faked in unit tests. */
export interface GitflowApi {
  status(cwd: string, options?: { fetch?: boolean | undefined } & CallOptions): Promise<StatusResult>;
  start(cwd: string, request: StartRequest, options?: CallOptions): Promise<StartResult>;
  finish(cwd: string, options?: CallOptions): Promise<FinishResult>;
  sync(cwd: string, options?: CallOptions): Promise<SyncResult>;
  tag(cwd: string, options?: CallOptions): Promise<TagResult>;
}

export interface PickItem<T> {
  label: string;
  description?: string | undefined;
  detail?: string | undefined;
  value: T;
}

/** User prompts (QuickPick, InputBox, modal confirmation). */
export interface Prompter {
  /** Resolves undefined when the user cancels. */
  pick<T>(items: readonly PickItem<T>[], options: { title: string; placeholder?: string | undefined }): Promise<T | undefined>;
  /** Resolves undefined when the user cancels; `validate` runs as the user types. */
  input(options: {
    title: string;
    prompt: string;
    placeholder?: string | undefined;
    value?: string | undefined;
    validate: (value: string) => string | undefined;
  }): Promise<string | undefined>;
  /** Modal confirmation; true only when the user picks `action`. */
  confirm(message: string, detail: string, action: string): Promise<boolean>;
}

/** Notifications; each resolves with the button the user picked. */
export interface Notifier {
  info(message: string, ...actions: string[]): Promise<string | undefined>;
  warn(message: string, ...actions: string[]): Promise<string | undefined>;
  error(message: string, ...actions: string[]): Promise<string | undefined>;
}

export interface Opener {
  openExternal(url: string): Promise<boolean>;
  openSettings(setting: string): Promise<void>;
}

/** Shows progress while `task` runs; the signal aborts when the user cancels. */
export interface ProgressReporter {
  run<T>(title: string, task: (signal: AbortSignal) => Promise<T>): Promise<T>;
}

export interface OutputLog {
  appendLine(line: string): void;
  show(): void;
}
