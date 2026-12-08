import { describe, expect, it, vi } from 'vitest';
import { canonicalPath, canonicalStatusPaths, pathKey, realNativePath, toNativePath } from '../src/paths.js';
import type { StatusResult } from '../src/types.js';

// A Windows file system where C:\Users\RUNNER~1 is the short name of
// C:\Users\runneradmin and nothing else exists.
function windowsRealpath(value: string): string {
  const long = value.replace(/^C:\\Users\\RUNNER~1(?=\\|$)/i, 'C:\\Users\\runneradmin');
  if (!/^C:\\Users\\runneradmin(\\|$)/i.test(long)) {
    throw Object.assign(new Error(`ENOENT: ${value}`), { code: 'ENOENT' });
  }
  return long;
}

describe('toNativePath', () => {
  it.each([
    ['C:/Users/runneradmin/work', 'C:\\Users\\runneradmin\\work'],
    ['c:\\work\\repo\\', 'C:\\work\\repo'],
    ['/c/Users/runneradmin/work with spaces', 'C:\\Users\\runneradmin\\work with spaces'],
    ['/d', 'D:\\'],
    ['C:/', 'C:\\'],
    ['C:\\', 'C:\\'],
    ['//server/share/repo/', '\\\\server\\share\\repo'],
    ['\\\\server\\share\\', '\\\\server\\share\\'],
    ['/tmp/x', '/tmp/x'],
    ['/usr/bin/', '/usr/bin/'],
    ['/cc/x', '/cc/x'],
    ['/', '/'],
  ])('win32: %s is %s', (value, expected) => {
    expect(toNativePath(value, 'win32')).toBe(expected);
  });

  it.each([
    ['/work/repo', '/work/repo'],
    ['/work/repo//', '/work/repo'],
    ['/', '/'],
    ['/c/x', '/c/x'],
    ['C:\\x\\', 'C:\\x\\'],
  ])('posix: %s is %s', (value, expected) => {
    expect(toNativePath(value, 'linux')).toBe(expected);
    expect(toNativePath(value, 'darwin')).toBe(expected);
  });
});

describe('realNativePath', () => {
  it('win32: expands 8.3 short names and returns the native spelling', () => {
    expect(realNativePath('C:/Users/RUNNER~1/AppData/Temp/', 'win32', windowsRealpath)).toBe(
      'C:\\Users\\runneradmin\\AppData\\Temp',
    );
    expect(realNativePath('/c/Users/runneradmin', 'win32', windowsRealpath)).toBe('C:\\Users\\runneradmin');
  });

  it('win32: upper-cases the drive letter the file system returns', () => {
    expect(realNativePath('c:/users/runneradmin', 'win32', (value) => value)).toBe('C:\\users\\runneradmin');
  });

  it('win32: throws on an MSYS mount instead of reading it on the current drive', () => {
    const realpath = vi.fn((value: string) => value);
    expect(() => realNativePath('/tmp/gitflow-client-x/repo', 'win32', realpath)).toThrow(/no Windows path known/);
    expect(realpath).not.toHaveBeenCalled();
  });

  it('throws when the path does not exist', () => {
    expect(() => realNativePath('D:/missing', 'win32', windowsRealpath)).toThrow(/ENOENT/);
  });

  it('posix: resolves with the given realpath, the path unchanged', () => {
    const realpath = vi.fn((value: string) => `/private${value}`);
    expect(realNativePath('/var/repo', 'darwin', realpath)).toBe('/private/var/repo');
    expect(realpath).toHaveBeenCalledWith('/var/repo');
  });
});

describe('canonicalPath', () => {
  it('win32: the canonical form when the path exists, else the native spelling', () => {
    expect(canonicalPath('C:/Users/RUNNER~1/work', 'win32', windowsRealpath)).toBe('C:\\Users\\runneradmin\\work');
    expect(canonicalPath('d:/gone/', 'win32', windowsRealpath)).toBe('D:\\gone');
    expect(canonicalPath('/tmp/gitflow-client-x/repo', 'win32', windowsRealpath)).toBe('/tmp/gitflow-client-x/repo');
  });

  it('posix: returns the path unchanged without touching the file system', () => {
    const realpath = vi.fn((value: string) => value);
    expect(canonicalPath('/work/repo/', 'linux', realpath)).toBe('/work/repo/');
    expect(realpath).not.toHaveBeenCalled();
  });
});

describe('pathKey', () => {
  it('win32: folds case, separators, drive forms and trailing separators', () => {
    expect(pathKey('C:/Work/Repo/', 'win32')).toBe('c:\\work\\repo');
    expect(pathKey('/c/work/repo', 'win32')).toBe('c:\\work\\repo');
    expect(pathKey('c:\\WORK\\repo', 'win32')).toBe('c:\\work\\repo');
    expect(pathKey('/tmp/Repo/', 'win32')).toBe('/tmp/repo/');
  });

  it('posix: keeps the case', () => {
    expect(pathKey('/Work/Repo/', 'linux')).toBe('/Work/Repo');
  });
});

describe('canonicalStatusPaths', () => {
  const status = {
    repoRoot: 'C:/Users/runneradmin/AppData/Local/Temp/work with spaces',
    gitDir: 'C:/Users/runneradmin/AppData/Local/Temp/work with spaces/.git',
    gitCommonDir: '/c/Users/runneradmin/AppData/Local/Temp/work with spaces/.git',
    branch: 'develop',
    version: { current: '1.4.2', file: 'VERSION', adapter: 'text' },
  } as unknown as StatusResult;

  it('win32: rewrites repoRoot, gitDir and gitCommonDir only', () => {
    expect(canonicalStatusPaths(status, 'win32', windowsRealpath)).toEqual({
      ...status,
      repoRoot: 'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\work with spaces',
      gitDir: 'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\work with spaces\\.git',
      gitCommonDir: 'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\work with spaces\\.git',
    });
  });

  it('win32: leaves fields the CLI did not send absent', () => {
    expect(canonicalStatusPaths({ branch: 'main' } as unknown as StatusResult, 'win32', windowsRealpath)).toEqual({
      branch: 'main',
    });
  });

  it('posix: returns the status as is', () => {
    expect(canonicalStatusPaths(status, 'linux')).toBe(status);
  });
});
