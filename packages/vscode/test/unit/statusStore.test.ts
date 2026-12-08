import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusStore } from '../../src/statusStore';
import { status } from './fixtures';

describe('StatusStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs one status for several refreshes within the debounce delay', async () => {
    const load = vi.fn(() => Promise.resolve(status({ branch: 'develop' })));
    const store = new StatusStore(load, { delayMs: 300 });
    store.set('/repo', status());

    for (let i = 0; i < 5; i++) {
      store.refresh('/repo');
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(300);

    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('/repo');
    expect(store.get('/repo')?.status?.branch).toBe('develop');
  });

  it('coalesces refreshes requested while a status runs into one more run', async () => {
    let finish: (value: ReturnType<typeof status>) => void = () => undefined;
    const load = vi.fn(
      () =>
        new Promise<ReturnType<typeof status>>((resolve) => {
          finish = resolve;
        }),
    );
    const store = new StatusStore(load, { delayMs: 0 });
    store.set('/repo', status());

    const first = store.refreshNow('/repo');
    void store.refreshNow('/repo');
    void store.refreshNow('/repo');
    finish(status({ branch: 'one' }));
    await first;
    await vi.advanceTimersByTimeAsync(0);
    finish(status({ branch: 'two' }));
    await vi.advanceTimersByTimeAsync(0);

    expect(load).toHaveBeenCalledTimes(2);
    expect(store.get('/repo')?.status?.branch).toBe('two');
  });

  it('keeps the last status and records the error when a refresh fails', async () => {
    const error = new Error('cannot run');
    const onError = vi.fn();
    const store = new StatusStore(() => Promise.reject(error), { onError });
    store.set('/repo', status());

    await store.refreshNow('/repo');

    expect(store.get('/repo')).toEqual({ status: status(), error });
    expect(onError).toHaveBeenCalledWith(error, '/repo');
  });

  it('notifies listeners with the repository that changed', async () => {
    const store = new StatusStore(() => Promise.resolve(status()));
    const changed: string[] = [];
    store.onDidChange((root) => changed.push(root));

    store.set('/a', status());
    await store.refreshNow('/a');
    store.delete('/a');

    expect(changed).toEqual(['/a', '/a', '/a']);
  });

  it('ignores refreshes of unknown repositories and drops a deleted one', async () => {
    const load = vi.fn(() => Promise.resolve(status()));
    const store = new StatusStore(load, { delayMs: 300 });

    store.refresh('/unknown');
    store.set('/repo', status());
    store.refresh('/repo');
    store.delete('/repo');
    await vi.advanceTimersByTimeAsync(1000);

    expect(load).not.toHaveBeenCalled();
    expect(store.get('/repo')).toBeUndefined();
  });

  it('refreshes every repository', async () => {
    const load = vi.fn((root: string) => Promise.resolve(status({ repoRoot: root })));
    const store = new StatusStore(load, { delayMs: 300 });
    store.set('/a', status());
    store.set('/b', status());

    store.refreshAll();
    await vi.advanceTimersByTimeAsync(300);

    expect(load.mock.calls.map(([root]) => root).sort()).toEqual(['/a', '/b']);
  });
});
