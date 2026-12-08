import { realpathSync } from 'node:fs';
import path from 'node:path';
import type { StatusResult } from './types.js';

/** Resolves a path on the file system; throws when it does not exist. */
export type RealPath = (path: string) => string;

/**
 * The platform's spelling of a path, without touching the file system. On
 * Windows Git Bash prints `C:/x` (git) where Windows programs use `C:\x`,
 * and may print the MSYS drive form `/c/x`: separators become backslashes,
 * `/c/x` becomes `C:\x`, the drive letter is upper-cased and trailing
 * separators are dropped. Any other POSIX path (an MSYS mount such as
 * `/tmp/x` or `/usr/x`) has no Windows form known here and is returned
 * unchanged. Elsewhere only trailing separators are dropped.
 */
export function toNativePath(value: string, platform: NodeJS.Platform = process.platform): string {
  if (platform !== 'win32') {
    return trimTrailingSeparators(value, path.posix);
  }
  const msysDrive = /^\/([a-zA-Z])(?=\/|$)/.exec(value);
  if (msysDrive === null && /^\/(?!\/)/.test(value)) {
    return value;
  }
  let native = value.replace(/\//g, '\\');
  if (msysDrive !== null) {
    native = `${msysDrive[1]}:${native.slice(2) || '\\'}`;
  }
  native = native.replace(/^([a-z]):/, (_match, drive: string) => `${drive.toUpperCase()}:`);
  return trimTrailingSeparators(native, path.win32);
}

/**
 * The canonical path of an existing file or folder, symlinks resolved.
 * Windows: the long form (8.3 short names such as `RUNNER~1` expanded) in
 * the native spelling. Throws when the path does not exist or, on Windows,
 * is a POSIX path toNativePath cannot map (an MSYS mount).
 */
export function realNativePath(value: string, platform: NodeJS.Platform = process.platform, realpath?: RealPath): string {
  if (platform !== 'win32') {
    return (realpath ?? realpathSync)(value);
  }
  const native = toNativePath(value, platform);
  if (native.startsWith('/') && !native.startsWith('//')) {
    // An MSYS mount: Windows would read it relative to the current drive.
    throw new Error(`no Windows path known for ${value}`);
  }
  return toNativePath((realpath ?? realpathSync.native)(native), platform);
}

/**
 * A path printed by the CLI as the caller's platform spells it, so it
 * compares equal to the paths an editor or Node.js report. Windows: the
 * canonical native form when the path exists, else its native spelling.
 * Elsewhere the path is returned unchanged.
 */
export function canonicalPath(value: string, platform: NodeJS.Platform = process.platform, realpath?: RealPath): string {
  if (platform !== 'win32') {
    return value;
  }
  try {
    return realNativePath(value, platform, realpath);
  } catch {
    return toNativePath(value, platform);
  }
}

/** A key to compare paths with: the native spelling, case-folded on Windows. */
export function pathKey(value: string, platform: NodeJS.Platform = process.platform): string {
  const native = toNativePath(value, platform);
  return platform === 'win32' ? native.toLowerCase() : native;
}

/** The status with its path fields (repoRoot, gitDir, gitCommonDir) passed through canonicalPath. */
export function canonicalStatusPaths(status: StatusResult, platform: NodeJS.Platform = process.platform, realpath?: RealPath): StatusResult {
  if (platform !== 'win32') {
    return status;
  }
  const canonical = { ...status };
  for (const field of ['repoRoot', 'gitDir', 'gitCommonDir'] as const) {
    // Checked anyway: a CLI that breaks the schema must not make this throw.
    const value: unknown = status[field];
    if (typeof value === 'string') {
      canonical[field] = canonicalPath(value, platform, realpath);
    }
  }
  return canonical;
}

function trimTrailingSeparators(value: string, api: path.PlatformPath): string {
  const root = api.parse(value).root;
  const separator = api === path.win32 ? /[\\/]$/ : /\/$/;
  let trimmed = value;
  while (trimmed.length > root.length && separator.test(trimmed)) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed;
}
