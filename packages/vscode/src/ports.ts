import type {
  CallOptions,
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
  WorktreeRemoveRequest,
  WorktreeRemoveResult,
} from '@codibre/gitflow-toolkit-client';

/** The part of GitflowClient the extension uses; faked in unit tests. */
export interface GitflowApi {
  status(cwd: string, options?: { fetch?: boolean | undefined } & CallOptions): Promise<StatusResult>;
  start(cwd: string, request: StartRequest, options?: CallOptions): Promise<StartResult>;
  finish(cwd: string, options?: CallOptions): Promise<FinishResult>;
  sync(cwd: string, options?: CallOptions): Promise<SyncResult>;
  tag(cwd: string, options?: CallOptions): Promise<TagResult>;
  worktreeList(cwd: string, options?: CallOptions): Promise<WorktreeListResult>;
  worktreeAdd(cwd: string, request: WorktreeAddRequest, options?: WorktreeAddOptions & CallOptions): Promise<WorktreeAddResult>;
  worktreeRemove(cwd: string, request: WorktreeRemoveRequest, options?: CallOptions): Promise<WorktreeRemoveResult>;
}

/** Workspace and window operations on folders. */
export interface WorkspaceFolders {
  /** Opens the folder in a new window. */
  openInNewWindow(path: string): Promise<void>;
  /** Adds the folder to the current workspace. */
  addToWorkspace(path: string): Promise<void>;
  /** Shows the folder in the operating system's file manager. */
  reveal(path: string): Promise<void>;
  /** The paths of the current workspace folders. */
  current(): string[];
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
