import {
  CliAbortedError,
  CliProtocolError,
  CliTimeoutError,
  GitflowCommandError,
  type FinishResult,
} from '@codibre/gitflow-toolkit-client';
import { describe, expect, it } from 'vitest';
import { RepositoryBusyError } from '../../src/lock';
import { failureMessage, finishOutcome, isWebUrl, startOutcome, syncOutcome, tagOutcome } from '../../src/messages';

const finished: FinishResult = {
  base: 'develop',
  head: 'feat/login',
  pushed: true,
  pullRequest: { url: 'https://github.com/o/r/pull/7', state: 'created' },
  compareUrl: 'https://github.com/o/r/compare/develop...feat/login?expand=1',
  mergeMethod: 'rebase',
};

describe('outcomes', () => {
  it('describes a started work branch and a pushed release', () => {
    expect(startOutcome({ branch: 'feat/x', type: 'feat', base: 'origin/develop', pushed: false })).toEqual({
      message: 'Started feat/x from origin/develop.',
    });
    expect(
      startOutcome({ branch: 'release/1.5.0', type: 'release', base: 'origin/develop', pushed: true, version: '1.5.0', commit: 'abc' })
        .message,
    ).toBe('Started release/1.5.0 (version 1.5.0) from origin/develop and pushed it.');
  });

  it('prefers the pull request URL over the compare URL', () => {
    expect(finishOutcome(finished)).toEqual({
      message: 'Pushed feat/login. Opened the pull request feat/login → develop. Merge it with rebase.',
      url: 'https://github.com/o/r/pull/7',
    });
  });

  it('falls back to the compare URL', () => {
    const outcome = finishOutcome({ ...finished, pullRequest: null });

    expect(outcome.url).toBe(finished.compareUrl);
    expect(outcome.message).toContain('Open the compare page');
  });

  it('offers no URL when there is neither', () => {
    const outcome = finishOutcome({ ...finished, pushed: false, pullRequest: null, compareUrl: null });

    expect(outcome.url).toBeUndefined();
    expect(outcome.message).toBe('Open a pull request feat/login → develop on your Git host. Merge it with rebase.');
  });

  it('describes sync with an existing pull request and when up to date', () => {
    const base = { base: 'develop', head: 'main', mergeMethod: 'merge' as const, compareUrl: null };

    expect(syncOutcome({ ...base, upToDate: false, pullRequest: { url: 'https://x/pull/1', state: 'existing' } })).toEqual({
      message: 'The pull request main → develop is already open. Merge it with a merge commit.',
      url: 'https://x/pull/1',
    });
    expect(syncOutcome({ ...base, upToDate: true, pullRequest: null })).toEqual({
      message: 'Nothing to sync: develop already contains main.',
    });
  });

  it('describes tag runs', () => {
    const tag = { tag: 'v1.5.0', version: '1.5.0', commit: '0123456789abcdef' };

    expect(tagOutcome({ ...tag, created: true, pushed: true }).message).toBe('Created tag v1.5.0 on 0123456 and pushed it.');
    expect(tagOutcome({ ...tag, created: false, pushed: true }).message).toBe('Tag v1.5.0 already existed; pushed it.');
    expect(tagOutcome({ ...tag, created: false, pushed: false }).message).toBe('Tag v1.5.0 already exists on the remote; nothing to do.');
  });
});

describe('failureMessage', () => {
  const failure = (result: Record<string, unknown>): GitflowCommandError =>
    new GitflowCommandError({ command: 'finish', exitCode: 1, message: "gh pr create failed", result, warnings: [], stderr: '' });

  it('shows the CLI message', () => {
    expect(failureMessage(failure({ pushed: false }))).toBe('gitflow finish failed: gh pr create failed');
  });

  it('mentions a push that already happened', () => {
    expect(failureMessage(failure({ pushed: true }))).toBe(
      'gitflow finish failed: gh pr create failed The branch was pushed, but the command did not complete.',
    );
  });

  it('maps the other errors', () => {
    expect(failureMessage(new CliProtocolError({ reason: 'x', stdout: '', stderr: '' }))).toContain('unexpected response');
    expect(failureMessage(new CliTimeoutError(1000))).toBe('Gitflow did not finish within 1000 ms and was stopped.');
    expect(failureMessage(new CliAbortedError())).toBe('Gitflow was cancelled and stopped.');
    expect(failureMessage(new RepositoryBusyError('/work/app'))).toBe('A gitflow command is already running for /work/app.');
    expect(failureMessage('weird')).toBe('weird');
  });
});

describe('isWebUrl', () => {
  it.each([
    ['https://github.com/o/r/pull/1', true],
    ['http://git.example.com/o/r/compare/a...b', true],
    ['file:///etc/passwd', false],
    ['command:workbench.action.reloadWindow', false],
    ['not a url', false],
  ])('%s → %s', (url, expected) => {
    expect(isWebUrl(url)).toBe(expected);
  });
});
