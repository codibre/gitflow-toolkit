import { CliNotFoundError } from './errors.js';
import { type Host, nodeHost, pathApi, pathDirectories } from './host.js';

export interface LocateCliOptions {
  /** Explicit path to `bin/gitflow`, e.g. from a user setting. */
  cliPath?: string | undefined;
  /** Path to a copy of the CLI shipped with the caller. */
  bundledCliPath?: string | undefined;
}

/**
 * Finds the CLI: `cliPath`, then `bundledCliPath`, then the first `gitflow`
 * on PATH. Throws CliNotFoundError listing every location tried.
 */
export function locateCli(options: LocateCliOptions, host: Host = nodeHost): string {
  const api = pathApi(host);
  const candidates = [
    options.cliPath,
    options.bundledCliPath,
    ...pathDirectories(host).map((dir) => api.join(dir, 'gitflow')),
  ].filter((candidate): candidate is string => candidate !== undefined && candidate !== '');

  const found = candidates.find((candidate) => host.isFile(candidate));
  if (found === undefined) {
    throw new CliNotFoundError(candidates);
  }
  return found;
}
