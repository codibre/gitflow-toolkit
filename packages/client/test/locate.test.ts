import { describe, expect, it } from 'vitest';
import { CliNotFoundError } from '../src/errors.js';
import { locateCli } from '../src/locate.js';
import { fakeHost } from './host.js';

describe('locateCli', () => {
  const env = { PATH: '/usr/local/bin:/home/dev/.local/bin' };

  it('prefers the explicit cliPath', () => {
    const host = fakeHost('linux', env, ['/opt/gf/bin/gitflow', '/ext/cli/bin/gitflow', '/usr/local/bin/gitflow']);

    expect(locateCli({ cliPath: '/opt/gf/bin/gitflow', bundledCliPath: '/ext/cli/bin/gitflow' }, host)).toBe(
      '/opt/gf/bin/gitflow',
    );
  });

  it('uses the bundled CLI before PATH', () => {
    const host = fakeHost('linux', env, ['/ext/cli/bin/gitflow', '/usr/local/bin/gitflow']);

    expect(locateCli({ bundledCliPath: '/ext/cli/bin/gitflow' }, host)).toBe('/ext/cli/bin/gitflow');
  });

  it('falls back to the first gitflow on PATH', () => {
    const host = fakeHost('linux', env, ['/home/dev/.local/bin/gitflow']);

    expect(locateCli({ cliPath: '/missing/gitflow', bundledCliPath: '/ext/cli/bin/gitflow' }, host)).toBe(
      '/home/dev/.local/bin/gitflow',
    );
  });

  it('scans the Windows Path variable, whatever its case, with ; as separator', () => {
    const host = fakeHost('win32', { Path: 'C:\\Windows;C:\\Users\\dev\\.local\\bin' }, [
      'C:\\Users\\dev\\.local\\bin\\gitflow',
    ]);

    expect(locateCli({}, host)).toBe('C:\\Users\\dev\\.local\\bin\\gitflow');
  });

  it('ignores empty and relative PATH entries', () => {
    const host = fakeHost('linux', { PATH: ':.:bin:/usr/bin' }, ['gitflow', 'bin/gitflow', '/usr/bin/gitflow']);

    expect(locateCli({}, host)).toBe('/usr/bin/gitflow');
  });

  it('throws CliNotFoundError listing every location tried', () => {
    const host = fakeHost('linux', env, []);

    let caught: unknown;
    try {
      locateCli({ cliPath: '/opt/gf/bin/gitflow', bundledCliPath: '/ext/cli/bin/gitflow' }, host);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CliNotFoundError);
    expect((caught as CliNotFoundError).tried).toEqual([
      '/opt/gf/bin/gitflow',
      '/ext/cli/bin/gitflow',
      '/usr/local/bin/gitflow',
      '/home/dev/.local/bin/gitflow',
    ]);
  });
});
