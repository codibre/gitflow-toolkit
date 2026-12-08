import { describe, expect, it } from 'vitest';
import { locateBash, toBashScriptPath } from '../src/bash.js';
import { BashNotFoundError } from '../src/errors.js';
import { fakeHost } from './host.js';

describe('locateBash on POSIX', () => {
  it('uses the bashPath option', () => {
    const host = fakeHost('darwin', { PATH: '/bin' }, ['/opt/homebrew/bin/bash', '/bin/bash']);

    expect(locateBash({ bashPath: '/opt/homebrew/bin/bash' }, host)).toBe('/opt/homebrew/bin/bash');
  });

  it('finds bash on PATH', () => {
    const host = fakeHost('linux', { PATH: '/usr/local/bin:/usr/bin:/bin' }, ['/usr/bin/bash', '/bin/bash']);

    expect(locateBash({}, host)).toBe('/usr/bin/bash');
  });

  it('throws BashNotFoundError when PATH has no bash', () => {
    const host = fakeHost('linux', { PATH: '/usr/bin' }, []);

    expect(() => locateBash({}, host)).toThrow(BashNotFoundError);
  });
});

describe('locateBash on Windows', () => {
  const baseEnv = {
    SystemRoot: 'C:\\Windows',
    ProgramFiles: 'C:\\Program Files',
    LOCALAPPDATA: 'C:\\Users\\dev\\AppData\\Local',
  };

  it('uses the bashPath option', () => {
    const host = fakeHost('win32', { ...baseEnv, Path: '' }, ['D:\\tools\\Git\\bin\\bash.exe']);

    expect(locateBash({ bashPath: 'D:\\tools\\Git\\bin\\bash.exe' }, host)).toBe('D:\\tools\\Git\\bin\\bash.exe');
  });

  it('derives Git for Windows bash from git.exe in cmd', () => {
    const host = fakeHost(
      'win32',
      { ...baseEnv, Path: 'C:\\Windows\\System32;D:\\Git\\cmd' },
      ['C:\\Windows\\System32\\bash.exe', 'D:\\Git\\cmd\\git.exe', 'D:\\Git\\bin\\bash.exe'],
    );

    expect(locateBash({}, host)).toBe('D:\\Git\\bin\\bash.exe');
  });

  it('derives Git for Windows bash from git.exe in mingw64\\bin', () => {
    const host = fakeHost('win32', { ...baseEnv, PATH: 'D:\\Git\\mingw64\\bin' }, [
      'D:\\Git\\mingw64\\bin\\git.exe',
      'D:\\Git\\bin\\bash.exe',
    ]);

    expect(locateBash({}, host)).toBe('D:\\Git\\bin\\bash.exe');
  });

  it('falls back to the standard install location', () => {
    const host = fakeHost('win32', { ...baseEnv, Path: 'C:\\Windows\\System32' }, [
      'C:\\Windows\\System32\\bash.exe',
      'C:\\Program Files\\Git\\bin\\bash.exe',
    ]);

    expect(locateBash({}, host)).toBe('C:\\Program Files\\Git\\bin\\bash.exe');
  });

  it('falls back to the per-user install location', () => {
    const host = fakeHost('win32', { ...baseEnv, Path: '' }, [
      'C:\\Users\\dev\\AppData\\Local\\Programs\\Git\\bin\\bash.exe',
    ]);

    expect(locateBash({}, host)).toBe('C:\\Users\\dev\\AppData\\Local\\Programs\\Git\\bin\\bash.exe');
  });

  it('never picks the WSL launcher, even when given as bashPath', () => {
    const host = fakeHost('win32', { ...baseEnv, Path: 'C:\\WINDOWS\\system32' }, [
      'C:\\WINDOWS\\system32\\bash.exe',
      'C:\\Program Files\\Git\\bin\\bash.exe',
    ]);

    expect(locateBash({ bashPath: 'C:\\WINDOWS\\system32\\bash.exe' }, host)).toBe(
      'C:\\Program Files\\Git\\bin\\bash.exe',
    );
  });

  it('throws BashNotFoundError listing the locations tried', () => {
    const host = fakeHost('win32', { ...baseEnv, Path: 'C:\\Windows\\System32' }, ['C:\\Windows\\System32\\bash.exe']);

    let caught: unknown;
    try {
      locateBash({}, host);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(BashNotFoundError);
    expect((caught as BashNotFoundError).tried).toEqual([
      'C:\\Program Files\\Git\\bin\\bash.exe',
      'C:\\Users\\dev\\AppData\\Local\\Programs\\Git\\bin\\bash.exe',
    ]);
  });
});

describe('toBashScriptPath', () => {
  it('keeps POSIX paths', () => {
    expect(toBashScriptPath('/opt/gf/bin/gitflow', 'linux')).toBe('/opt/gf/bin/gitflow');
  });

  it('uses forward slashes on Windows', () => {
    expect(toBashScriptPath('C:\\Users\\dev\\gitflow toolkit\\bin\\gitflow', 'win32')).toBe(
      'C:/Users/dev/gitflow toolkit/bin/gitflow',
    );
  });
});
