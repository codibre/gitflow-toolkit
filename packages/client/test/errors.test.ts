import { describe, expect, it } from 'vitest';
import {
  BashNotFoundError,
  CliAbortedError,
  CliNotFoundError,
  CliProtocolError,
  CliTimeoutError,
  CliVersionError,
  GitflowCommandError,
  GitflowError,
  GitflowUsageError,
  WORK_BRANCH_NAME_PATTERN,
} from '../src/index.js';

describe('error classes', () => {
  it('keep the exit code, message, partial result, warnings and stderr of a failed command', () => {
    const error = new GitflowCommandError({
      command: 'start',
      exitCode: 1,
      message: "branch 'release/1.5.0' was created locally but the push failed",
      result: { branch: 'release/1.5.0', pushed: false },
      warnings: ['a warning'],
      stderr: 'gitflow: error: push failed\n',
    });

    expect(error).toBeInstanceOf(GitflowCommandError);
    expect(error).toBeInstanceOf(GitflowError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('GitflowCommandError');
    expect(error.command).toBe('start');
    expect(error.exitCode).toBe(1);
    expect(error.message).toBe("branch 'release/1.5.0' was created locally but the push failed");
    expect(error.result).toEqual({ branch: 'release/1.5.0', pushed: false });
    expect(error.warnings).toEqual(['a warning']);
    expect(error.stderr).toBe('gitflow: error: push failed\n');
  });

  it('make a usage error a command error with exit code 2', () => {
    const error = new GitflowUsageError({
      command: 'start',
      message: 'usage: gitflow start <type> [<name>]',
      result: {},
      warnings: [],
      stderr: '',
    });

    expect(error).toBeInstanceOf(GitflowUsageError);
    expect(error).toBeInstanceOf(GitflowCommandError);
    expect(error).toBeInstanceOf(GitflowError);
    expect(error.name).toBe('GitflowUsageError');
    expect(error.exitCode).toBe(2);
  });

  it('list the locations tried when the CLI is not found', () => {
    const error = new CliNotFoundError(['/opt/gitflow/bin/gitflow', 'PATH (/usr/bin:/bin)']);

    expect(error).toBeInstanceOf(GitflowError);
    expect(error.name).toBe('CliNotFoundError');
    expect(error.tried).toEqual(['/opt/gitflow/bin/gitflow', 'PATH (/usr/bin:/bin)']);
    expect(error.message).toContain('/opt/gitflow/bin/gitflow');
    expect(error.message).toContain('PATH (/usr/bin:/bin)');
  });

  it('list the locations tried when bash is not found', () => {
    const error = new BashNotFoundError(['C:\\Program Files\\Git\\bin\\bash.exe']);

    expect(error).toBeInstanceOf(GitflowError);
    expect(error.name).toBe('BashNotFoundError');
    expect(error.tried).toEqual(['C:\\Program Files\\Git\\bin\\bash.exe']);
    expect(error.message).toContain('C:\\Program Files\\Git\\bin\\bash.exe');
    expect(error.message).toContain('Git for Windows');
  });

  it('name both versions and how to update when the CLI is too old', () => {
    const error = new CliVersionError({ cliPath: '/usr/bin/gitflow', found: '0.3.0', required: '0.4.0' });

    expect(error).toBeInstanceOf(GitflowError);
    expect(error.name).toBe('CliVersionError');
    expect(error.found).toBe('0.3.0');
    expect(error.required).toBe('0.4.0');
    expect(error.cliPath).toBe('/usr/bin/gitflow');
    expect(error.message).toContain('0.3.0');
    expect(error.message).toContain('0.4.0');
    expect(error.message).toContain('install.sh');
  });

  it('include the first bytes of stdout and stderr in a protocol error', () => {
    const error = new CliProtocolError({
      reason: 'stdout is not JSON',
      stdout: `not json ${'x'.repeat(1000)}`,
      stderr: 'boom',
    });

    expect(error).toBeInstanceOf(GitflowError);
    expect(error.name).toBe('CliProtocolError');
    expect(error.message).toContain('stdout is not JSON');
    expect(error.message).toContain('not json');
    expect(error.message).toContain('boom');
    expect(error.message.length).toBeLessThan(800);
    expect(error.stdout).toHaveLength(1009);
    expect(error.stderr).toBe('boom');
  });

  it('report timeouts and aborts', () => {
    const timeout = new CliTimeoutError(5000);
    const aborted = new CliAbortedError();

    expect(timeout).toBeInstanceOf(GitflowError);
    expect(timeout.name).toBe('CliTimeoutError');
    expect(timeout.timeoutMs).toBe(5000);
    expect(timeout.message).toContain('5000 ms');
    expect(aborted).toBeInstanceOf(GitflowError);
    expect(aborted.name).toBe('CliAbortedError');
  });
});

describe('WORK_BRANCH_NAME_PATTERN', () => {
  it.each(['x', 'my-branch', '1234-fix.login_page'])('accepts %s', (name) => {
    expect(WORK_BRANCH_NAME_PATTERN.test(name)).toBe(true);
  });

  it.each(['', '-x', 'My-Branch', 'a/b', 'a b', '.x'])('rejects %j', (name) => {
    expect(WORK_BRANCH_NAME_PATTERN.test(name)).toBe(false);
  });
});
