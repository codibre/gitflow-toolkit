export class RepositoryBusyError extends Error {
  constructor(readonly root: string) {
    super(`a gitflow command is already running for ${root}`);
    this.name = 'RepositoryBusyError';
  }
}

/**
 * One mutating gitflow command per repository at a time, within this
 * window. Other windows are covered by the CLI's own checks.
 */
export class RepositoryLock {
  private readonly busy = new Set<string>();

  isBusy(root: string): boolean {
    return this.busy.has(root);
  }

  async run<T>(root: string, task: () => Promise<T>): Promise<T> {
    if (this.busy.has(root)) {
      throw new RepositoryBusyError(root);
    }
    this.busy.add(root);
    try {
      return await task();
    } finally {
      this.busy.delete(root);
    }
  }
}
