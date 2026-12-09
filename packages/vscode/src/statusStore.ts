import type { StatusResult } from '@codibre/gitflow-toolkit-client';
import { Emitter, type Disposable } from './events';

export interface RepositoryState {
  /** The last status read; kept when a later refresh fails. */
  status: StatusResult | undefined;
  error: Error | undefined;
}

export interface StatusStoreOptions {
  /** Refreshes requested within this delay run once (default 300 ms). */
  delayMs?: number | undefined;
  onError?: ((error: unknown, root: string) => void) | undefined;
}

/**
 * The gitflow status of each known repository. Refreshes are debounced and
 * coalesced: at most one `status` runs per repository, and requests made
 * while it runs lead to exactly one more run.
 */
export class StatusStore implements Disposable {
  private readonly states = new Map<string, RepositoryState>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly running = new Map<string, Promise<void>>();
  private readonly again = new Set<string>();
  private readonly changed = new Emitter<string>();
  private readonly delayMs: number;

  /** Fires with the root of the repository whose state changed. */
  readonly onDidChange = this.changed.event;

  constructor(
    private readonly load: (root: string) => Promise<StatusResult>,
    private readonly options: StatusStoreOptions = {},
  ) {
    this.delayMs = options.delayMs ?? 300;
  }

  get(root: string): RepositoryState | undefined {
    return this.states.get(root);
  }

  roots(): string[] {
    return [...this.states.keys()];
  }

  set(root: string, status: StatusResult): void {
    this.states.set(root, { status, error: undefined });
    this.changed.fire(root);
  }

  delete(root: string): void {
    this.cancelTimer(root);
    this.again.delete(root);
    if (this.states.delete(root)) {
      this.changed.fire(root);
    }
  }

  /**
   * Starts tracking a repository known only from a container (its status
   * loads when its node is expanded); a no-op for a known one.
   */
  ensure(root: string): void {
    if (this.states.has(root)) {
      return;
    }
    this.states.set(root, { status: undefined, error: undefined });
    void this.refreshNow(root);
  }

  /** Schedules a debounced refresh of a known repository. */
  refresh(root: string): void {
    if (!this.states.has(root)) {
      return;
    }
    this.cancelTimer(root);
    this.timers.set(
      root,
      setTimeout(() => {
        this.timers.delete(root);
        void this.refreshNow(root);
      }, this.delayMs),
    );
  }

  refreshAll(): void {
    for (const root of this.states.keys()) {
      this.refresh(root);
    }
  }

  /** Refreshes at once, or once more after the run in progress. */
  refreshNow(root: string): Promise<void> {
    const current = this.running.get(root);
    if (current !== undefined) {
      this.again.add(root);
      return current;
    }
    const run = this.reload(root).finally(() => {
      this.running.delete(root);
      if (this.again.delete(root) && this.states.has(root)) {
        void this.refreshNow(root);
      }
    });
    this.running.set(root, run);
    return run;
  }

  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.changed.dispose();
  }

  private async reload(root: string): Promise<void> {
    let next: RepositoryState;
    try {
      next = { status: await this.load(root), error: undefined };
    } catch (error) {
      next = { status: this.states.get(root)?.status, error: error instanceof Error ? error : new Error(String(error)) };
      this.options.onError?.(error, root);
    }
    if (this.states.has(root)) {
      this.states.set(root, next);
      this.changed.fire(root);
    }
  }

  private cancelTimer(root: string): void {
    const timer = this.timers.get(root);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(root);
    }
  }
}
