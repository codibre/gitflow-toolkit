/**
 * Path comparison between the CLI's `repoRoot` and editor paths. On Windows
 * Git Bash may print `C:/x` while the editor has `c:\x`.
 */
export function normalizePath(path: string, platform: NodeJS.Platform = process.platform): string {
  let normalized = platform === 'win32' ? path.replace(/\\/g, '/').toLowerCase() : path;
  while (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

export function samePath(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
  return normalizePath(a, platform) === normalizePath(b, platform);
}

export function isSameOrInside(child: string, parent: string, platform: NodeJS.Platform = process.platform): boolean {
  const c = normalizePath(child, platform);
  const p = normalizePath(parent, platform);
  return c === p || c.startsWith(p.endsWith('/') ? p : `${p}/`);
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
