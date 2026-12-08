import { BashNotFoundError, CliNotFoundError, CliVersionError, GitflowCommandError } from '@codibre/gitflow-toolkit-client';
import { describe, expect, it } from 'vitest';
import { INSTALL_URL, SetupErrorReporter } from '../../src/setupErrors';
import { FakeNotifier, fakeOpener } from './fakes';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('SetupErrorReporter', () => {
  it('shows one notification for many failures with a missing CLI', () => {
    const notifier = new FakeNotifier();
    const reporter = new SetupErrorReporter(notifier, fakeOpener());

    for (let i = 0; i < 10; i++) {
      expect(reporter.report(new CliNotFoundError(['PATH']))).toBe(true);
    }

    expect(notifier.shown).toHaveLength(1);
    expect(notifier.shown[0]).toMatchObject({ level: 'error', actions: ['Install gitflow', 'Set CLI Path'] });
    expect(notifier.shown[0]?.message).toContain('gitflow CLI not found');
  });

  it('shows again after a reset', () => {
    const notifier = new FakeNotifier();
    const reporter = new SetupErrorReporter(notifier, fakeOpener());

    reporter.report(new CliNotFoundError(['PATH']));
    reporter.reset();
    reporter.report(new CliNotFoundError(['PATH']));

    expect(notifier.shown).toHaveLength(2);
  });

  it('leaves command errors to the caller', () => {
    const notifier = new FakeNotifier();
    const reporter = new SetupErrorReporter(notifier, fakeOpener());
    const error = new GitflowCommandError({ command: 'finish', exitCode: 1, message: 'x', result: {}, warnings: [], stderr: '' });

    expect(reporter.report(error)).toBe(false);
    expect(notifier.shown).toEqual([]);
  });

  it('opens the install page or the setting the user picks', async () => {
    const notifier = new FakeNotifier();
    const opener = fakeOpener();
    notifier.answers = ['Update gitflow'];
    new SetupErrorReporter(notifier, opener).report(new CliVersionError({ cliPath: '/x', found: '0.3.0', required: '0.4.0' }));
    await flush();

    expect(opener.openExternal).toHaveBeenCalledWith(INSTALL_URL);

    notifier.answers = ['Set Bash Path'];
    new SetupErrorReporter(notifier, opener).report(new BashNotFoundError(['C:\\Program Files\\Git\\bin\\bash.exe']));
    await flush();

    expect(opener.openSettings).toHaveBeenCalledWith('gitflow.bashPath');
  });
});
