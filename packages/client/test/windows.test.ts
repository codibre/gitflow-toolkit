import { describe, expect, it } from 'vitest';
import { taskkillPath } from '../src/windows.js';

describe('taskkillPath', () => {
  it('takes taskkill.exe from the system directory, whatever the case of SystemRoot', () => {
    expect(taskkillPath({ SystemRoot: 'D:\\Windows' })).toBe('D:\\Windows\\System32\\taskkill.exe');
    expect(taskkillPath({ SYSTEMROOT: 'E:\\WINNT' })).toBe('E:\\WINNT\\System32\\taskkill.exe');
    expect(taskkillPath({})).toBe('C:\\Windows\\System32\\taskkill.exe');
  });
});
