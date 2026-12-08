import { describe, expect, it } from 'vitest';
import { GitflowError } from '../src/errors.js';
import { MAX_WINDOWS_ARGUMENT_LENGTH, msysSignal, quoteMsysArgument, quoteWindowsProgram, taskkillPath } from '../src/windows.js';
import { msysArgv } from './msys.js';

const BASH = 'C:\\Program Files\\Git\\bin\\bash.exe';

function commandLine(args: readonly string[]): string {
  return [quoteWindowsProgram(BASH), ...args.map(quoteMsysArgument)].join(' ');
}

describe('quoteMsysArgument', () => {
  it('reproduces the CI failure: the MSYS2 runtime strips single quotes Node.js leaves unquoted', () => {
    expect(msysArgv(`"${BASH}" 'quoted'`)).toEqual([BASH, 'quoted']);
  });

  it.each<[string, string[]]>([
    ['plain words', ['start', 'feat', '1234-login', '--json', '--version', '2.1.0']],
    ['paths', ['C:/Users/runneradmin/gitflow', 'C:\\work\\repo', '\\\\server\\share\\x', 'C:\\dir\\', 'café']],
    ['spaces and other separators', ['a b', ' lead', 'trail ', 'tab\there', 'new\nline', 'cr\rlf']],
    ['shell syntax', ['x;touch pwned', '$(touch pwned)', '`id`', 'a|b', 'a&&b', '>out', '$HOME', '%PATH%', '!x']],
    ['single quotes', ["'quoted'", "it's", "'", "''"]],
    ['double quotes', ['"', '""', 'say "hi"', 'a"b"c', '"C:\\x"']],
    ['backslashes', ['\\', '\\\\', 'x\\', 'a\\"b', 'a\\\\"b', '\\"', 'C:\\x\\"', 'C:\\x y\\']],
    ['glob patterns', ['*', '?', '[ab]', 'C:/*', '*.ts', '{a,b}', '{}', 'a{b', 'x]']],
    ['a leading tilde or at sign', ['~', '~/x', '~root', '@file', '@', 'a@b', 'a~b']],
    ['parentheses', ['(x)', 'a(b', ')']],
    ['an empty argument', ['', 'x', '']],
    ['non-ASCII text', ['é', 'ação nova', 'ü"ß', '日本']],
  ])('passes %s through verbatim', (_label, args) => {
    expect(msysArgv(commandLine(args))).toEqual([BASH, ...args]);
  });

  it('leaves arguments the runtime takes as is unquoted', () => {
    expect(quoteMsysArgument('feat')).toBe('feat');
    expect(quoteMsysArgument('C:\\work\\repo')).toBe('C:\\work\\repo');
    expect(quoteMsysArgument('C:/Users/me/gitflow')).toBe('C:/Users/me/gitflow');
  });

  it('double-quotes the rest, escaping backslashes and double quotes', () => {
    expect(quoteMsysArgument("'quoted'")).toBe(`"'quoted'"`);
    expect(quoteMsysArgument('a b\\')).toBe('"a b\\\\"');
    expect(quoteMsysArgument('say "hi"')).toBe('"say \\"hi\\""');
    expect(quoteMsysArgument('')).toBe('""');
    expect(quoteMsysArgument('@file')).toBe('"@file"');
  });

  it('rejects a quoted argument longer than the runtime glob buffer', () => {
    expect(quoteMsysArgument('x'.repeat(MAX_WINDOWS_ARGUMENT_LENGTH + 1))).toHaveLength(MAX_WINDOWS_ARGUMENT_LENGTH + 1);
    expect(() => quoteMsysArgument(`${'x '.repeat(MAX_WINDOWS_ARGUMENT_LENGTH)}`)).toThrow(GitflowError);
    expect(() => quoteMsysArgument(`${'x '.repeat(MAX_WINDOWS_ARGUMENT_LENGTH)}`)).toThrow(/longer than the 4096/);
  });
});

describe('quoteWindowsProgram', () => {
  it('quotes the program path and refuses a double quote in it', () => {
    expect(quoteWindowsProgram(BASH)).toBe(`"${BASH}"`);
    expect(() => quoteWindowsProgram('C:\\a"b\\bash.exe')).toThrow(GitflowError);
  });
});

describe('msysSignal', () => {
  it.each<[number | null, NodeJS.Signals | undefined]>([
    [2304, 'SIGKILL'],
    [15 << 8, 'SIGTERM'],
    [(0x80 | 11) << 8, 'SIGSEGV'],
    [2 << 8, 'SIGINT'],
    [0, undefined],
    [1, undefined],
    [255, undefined],
    [0x101, undefined],
    [40 << 8, undefined],
    [0xc000013a, undefined],
    [null, undefined],
  ])('reads exit code %s as %s', (exitCode, signal) => {
    expect(msysSignal(exitCode)).toBe(signal);
  });
});

describe('taskkillPath', () => {
  it('takes taskkill.exe from the system directory, whatever the case of SystemRoot', () => {
    expect(taskkillPath({ SystemRoot: 'D:\\Windows' })).toBe('D:\\Windows\\System32\\taskkill.exe');
    expect(taskkillPath({ SYSTEMROOT: 'E:\\WINNT' })).toBe('E:\\WINNT\\System32\\taskkill.exe');
    expect(taskkillPath({})).toBe('C:\\Windows\\System32\\taskkill.exe');
  });
});
