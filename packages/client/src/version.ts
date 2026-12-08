import { CliVersionError } from './errors.js';
import { runCli } from './exec.js';

/** Oldest CLI this client works with; mirrors `gitflowToolkit.minCliVersion`. */
export const MIN_CLI_VERSION = '0.4.0';

export type Version = readonly [number, number, number];

/** Parses a plain `X.Y.Z` (the CLI rejects pre-release versions). */
export function parseVersion(text: string): Version | undefined {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(text.trim());
  if (match === null) {
    return undefined;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareVersions(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export interface VersionCheckerOptions {
  env?: NodeJS.ProcessEnv | undefined;
  timeoutMs?: number | undefined;
}

/**
 * Runs `gitflow --version` once per CLI path and checks it against a
 * minimum. A failed check is not cached, so an updated CLI is accepted
 * without restarting the caller.
 */
export class VersionChecker {
  private readonly versions = new Map<string, Promise<string>>();

  constructor(private readonly options: VersionCheckerOptions = {}) {}

  /** Resolves with the CLI version; throws CliVersionError when it is older than `minimum` or unreadable. */
  async check(bash: string, cli: string, minimum: string): Promise<string> {
    const required = parseVersion(minimum);
    if (required === undefined) {
      throw new TypeError(`invalid minimum CLI version '${minimum}': expected X.Y.Z`);
    }
    const found = await this.version(bash, cli);
    const parsed = parseVersion(found);
    if (parsed === undefined || compareVersions(parsed, required) < 0) {
      this.versions.delete(cli);
      throw new CliVersionError({ cliPath: cli, found, required: minimum });
    }
    return found;
  }

  private version(bash: string, cli: string): Promise<string> {
    let pending = this.versions.get(cli);
    if (pending === undefined) {
      pending = runCli(bash, cli, ['--version'], { env: this.options.env, timeoutMs: this.options.timeoutMs }).then(
        (output) => output.stdout.trim() || `(no output, exit code ${output.exitCode})`,
      );
      pending.catch(() => this.versions.delete(cli));
      this.versions.set(cli, pending);
    }
    return pending;
  }
}
