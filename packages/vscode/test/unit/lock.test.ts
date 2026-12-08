import { describe, expect, it } from 'vitest';
import { RepositoryBusyError, RepositoryLock } from '../../src/lock';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('RepositoryLock', () => {
  it('rejects a second task for the same repository while the first runs', async () => {
    const lock = new RepositoryLock();
    const gate = deferred();
    const first = lock.run('/repo', () => gate.promise);

    expect(lock.isBusy('/repo')).toBe(true);
    await expect(lock.run('/repo', () => Promise.resolve())).rejects.toBeInstanceOf(RepositoryBusyError);

    gate.resolve();
    await first;
    expect(lock.isBusy('/repo')).toBe(false);
  });

  it('allows tasks for another repository at the same time', async () => {
    const lock = new RepositoryLock();
    const gate = deferred();
    const first = lock.run('/a', () => gate.promise);

    await expect(lock.run('/b', () => Promise.resolve('b'))).resolves.toBe('b');

    gate.resolve();
    await first;
  });

  it('releases the repository when the task fails', async () => {
    const lock = new RepositoryLock();

    await expect(lock.run('/repo', () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(lock.run('/repo', () => Promise.resolve(1))).resolves.toBe(1);
  });
});
