import { chmodSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { samePath } from './paths';

/** Where the CLI the client runs comes from, in the client's lookup order. */
export type CliSource = 'setting' | 'bundled' | 'path';

export interface PrepareOptions {
  platform?: NodeJS.Platform;
  log?: (line: string) => void;
  /** Replaces fs.chmodSync (tests). */
  chmod?: (file: string, mode: number) => void;
}

/**
 * The CLI copy shipped in the extension package (`cli/bin/gitflow`), or
 * undefined when there is none (the extension runs from source). On macOS
 * and Linux, restores the executable bit of the command and the adapters
 * when the installer dropped it: the CLI runs adapters directly.
 */
export function prepareBundledCli(extensionPath: string, options: PrepareOptions = {}): string | undefined {
  const cli = path.join(extensionPath, 'cli', 'bin', 'gitflow');
  if (!isFile(cli)) {
    return undefined;
  }
  if ((options.platform ?? process.platform) !== 'win32') {
    restoreExecutableBits([cli, ...adapters(path.join(extensionPath, 'cli', 'adapters'))], options);
  }
  return cli;
}

export function cliSource(
  resolvedCli: string,
  options: { cliPath?: string | undefined; bundledCliPath?: string | undefined },
  platform: NodeJS.Platform = process.platform,
): CliSource {
  if (options.cliPath !== undefined && samePath(resolvedCli, options.cliPath, platform)) {
    return 'setting';
  }
  if (options.bundledCliPath !== undefined && samePath(resolvedCli, options.bundledCliPath, platform)) {
    return 'bundled';
  }
  return 'path';
}

function restoreExecutableBits(files: string[], options: PrepareOptions): void {
  const chmod = options.chmod ?? chmodSync;
  const restored: string[] = [];
  for (const file of files) {
    try {
      const mode = statSync(file).mode;
      if ((mode & 0o111) !== 0o111) {
        chmod(file, (mode & 0o7777) | 0o755);
        restored.push(path.basename(file));
      }
    } catch (error) {
      options.log?.(`Cannot make the bundled ${file} executable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (restored.length > 0) {
    options.log?.(`Made the bundled CLI executable again: ${restored.join(', ')}`);
  }
}

/** Adapter executables: every file in adapters/ but the JavaScript helpers. */
function adapters(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.endsWith('.js'))
      .map((entry) => path.join(dir, entry.name));
  } catch {
    return [];
  }
}

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}
