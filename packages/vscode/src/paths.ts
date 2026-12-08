import { canonicalPath, pathKey } from '@codibre/gitflow-toolkit-client';

/**
 * Path comparison between the CLI's `repoRoot` and editor paths, with the
 * client's normalization: on Windows Git Bash may print `C:/x` or `/c/x`
 * while the editor has `c:\x`.
 */
export function normalizePath(path: string, platform: NodeJS.Platform = process.platform): string {
  return pathKey(path, platform);
}

export function samePath(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
  return normalizePath(a, platform) === normalizePath(b, platform);
}

export function isSameOrInside(child: string, parent: string, platform: NodeJS.Platform = process.platform): boolean {
  const separator = platform === 'win32' ? '\\' : '/';
  const c = normalizePath(child, platform);
  const p = normalizePath(parent, platform);
  return c === p || c.startsWith(p.endsWith(separator) ? p : `${p}${separator}`);
}

/**
 * An editor path in the form the client reports repository roots in. On
 * Windows the long canonical form, so `C:\Users\RUNNER~1\x` or a path
 * through a symbolic link still matches; elsewhere unchanged.
 */
export function editorPath(path: string, platform: NodeJS.Platform = process.platform): string {
  return canonicalPath(path, platform);
}

/** The innermost entry whose root contains `path`. */
export function findOwner<T extends { root: string }>(
  entries: readonly T[],
  path: string,
  platform: NodeJS.Platform = process.platform,
): T | undefined {
  let owner: T | undefined;
  for (const entry of entries) {
    if (isSameOrInside(path, entry.root, platform) && (owner === undefined || entry.root.length > owner.root.length)) {
      owner = entry;
    }
  }
  return owner;
}

export function baseName(path: string): string {
  const segments = path.split(/[\\/]/).filter((segment) => segment !== '');
  return segments.at(-1) ?? path;
}
