import { BashNotFoundError, CliNotFoundError, CliVersionError } from '@codibre/gitflow-toolkit-client';
import type { Notifier, Opener } from './ports';

export const INSTALL_URL = 'https://github.com/codibre/gitflow-toolkit#installation';
export const GIT_FOR_WINDOWS_URL = 'https://gitforwindows.org';

interface Fix {
  label: string;
  run: (opener: Opener) => Promise<unknown>;
}

/**
 * Reports problems that make every command fail (CLI missing or too old,
 * no bash on Windows) once, with a fix, instead of once per command.
 * `reset` re-arms it, e.g. after the settings change.
 */
export class SetupErrorReporter {
  private reported = false;

  constructor(
    private readonly notifier: Notifier,
    private readonly opener: Opener,
  ) {}

  static isSetupError(error: unknown): boolean {
    return error instanceof CliNotFoundError || error instanceof BashNotFoundError || error instanceof CliVersionError;
  }

  /** True when `error` is a setup error (reported now or already). */
  report(error: unknown): boolean {
    if (!SetupErrorReporter.isSetupError(error)) {
      return false;
    }
    if (!this.reported) {
      this.reported = true;
      void this.show(error as Error);
    }
    return true;
  }

  reset(): void {
    this.reported = false;
  }

  private async show(error: Error): Promise<void> {
    const fixes = fixesFor(error);
    const choice = await this.notifier.error(`Gitflow: ${error.message}`, ...fixes.map((fix) => fix.label));
    await fixes.find((fix) => fix.label === choice)?.run(this.opener);
  }
}

function fixesFor(error: Error): Fix[] {
  const setCliPath: Fix = { label: 'Set CLI Path', run: (opener) => opener.openSettings('gitflow.cliPath') };
  if (error instanceof BashNotFoundError) {
    return [
      { label: 'Install Git for Windows', run: (opener) => opener.openExternal(GIT_FOR_WINDOWS_URL) },
      { label: 'Set Bash Path', run: (opener) => opener.openSettings('gitflow.bashPath') },
    ];
  }
  const install = error instanceof CliVersionError ? 'Update gitflow' : 'Install gitflow';
  return [{ label: install, run: (opener) => opener.openExternal(INSTALL_URL) }, setCliPath];
}
