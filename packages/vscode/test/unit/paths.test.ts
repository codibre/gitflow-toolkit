import { describe, expect, it } from 'vitest';
import { baseName, findOwner, isSameOrInside, samePath } from '../../src/paths';

describe('paths', () => {
  it.each([
    ['/repo', '/repo', true],
    ['/repo/', '/repo', true],
    ['/repo/src/a.ts', '/repo', true],
    ['/repository', '/repo', false],
    ['/other', '/repo', false],
  ])('posix: %s inside %s is %s', (child, parent, expected) => {
    expect(isSameOrInside(child, parent, 'linux')).toBe(expected);
  });

  it('compares Windows paths case-insensitively and across separators', () => {
    expect(samePath('c:\\Work\\Repo', 'C:/work/repo', 'win32')).toBe(true);
    expect(isSameOrInside('C:\\work\\repo\\src\\a.ts', 'C:/work/repo', 'win32')).toBe(true);
    expect(samePath('/Repo', '/repo', 'linux')).toBe(false);
  });

  it('finds the innermost repository that owns a path', () => {
    const repos = [{ root: '/work' }, { root: '/work/nested' }, { root: '/other' }];

    expect(findOwner(repos, '/work/nested/src/a.ts', 'linux')).toEqual({ root: '/work/nested' });
    expect(findOwner(repos, '/work/a.ts', 'linux')).toEqual({ root: '/work' });
    expect(findOwner(repos, '/elsewhere/a.ts', 'linux')).toBeUndefined();
  });

  it('takes the last segment as the name', () => {
    expect(baseName('/work/my repo/')).toBe('my repo');
    expect(baseName('C:\\work\\api')).toBe('api');
    expect(baseName('/')).toBe('/');
  });
});
