import { describe, expect, it } from 'vitest';
import { clientOptions, readSettings, statusTimeoutMs } from '../../src/settings';

function getter(values: Record<string, unknown>): (key: string) => unknown {
  return (key) => values[key];
}

describe('settings', () => {
  it('reads the settings with defaults', () => {
    expect(readSettings(getter({}))).toEqual({
      cliPath: undefined,
      bashPath: undefined,
      statusFetch: false,
      timeoutSeconds: 120,
      worktreeOpenAfterCreate: 'ask',
    });
    expect(
      readSettings(
        getter({ cliPath: ' /opt/gitflow/bin/gitflow ', bashPath: '', statusFetch: true, timeoutSeconds: 1, 'worktree.openAfterCreate': 'newWindow' }),
      ),
    ).toEqual({ cliPath: '/opt/gitflow/bin/gitflow', bashPath: undefined, statusFetch: true, timeoutSeconds: 5, worktreeOpenAfterCreate: 'newWindow' });
  });

  it('falls back to ask for an unknown openAfterCreate value', () => {
    expect(readSettings(getter({ 'worktree.openAfterCreate': 'sometimes' })).worktreeOpenAfterCreate).toBe('ask');
  });

  it('caps the status timeout', () => {
    expect(statusTimeoutMs(readSettings(getter({ timeoutSeconds: 300 })))).toBe(30_000);
    expect(statusTimeoutMs(readSettings(getter({ timeoutSeconds: 10 })))).toBe(10_000);
  });

  it('builds the client options', () => {
    const onCommand = (): void => undefined;
    const options = clientOptions(readSettings(getter({ cliPath: '/x/gitflow', bashPath: 'C:\\Git\\bin\\bash.exe' })), {
      minCliVersion: '0.4.0',
      bundledCliPath: '/ext/cli/bin/gitflow',
      env: { PATH: '/usr/bin' },
      onCommand,
    });

    expect(options).toEqual({
      cliPath: '/x/gitflow',
      bundledCliPath: '/ext/cli/bin/gitflow',
      bashPath: 'C:\\Git\\bin\\bash.exe',
      minCliVersion: '0.4.0',
      timeoutMs: 120_000,
      env: { PATH: '/usr/bin', GIT_OPTIONAL_LOCKS: '0' },
      onCommand,
    });
  });
});
