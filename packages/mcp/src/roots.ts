import { statSync } from 'node:fs';
import path from 'node:path';
import { realNativePath } from '@codibre/gitflow-toolkit-client';

/** A repository argument that the server refuses: no CLI runs. */
export class RootError extends Error {
  readonly roots: readonly string[];

  constructor(message: string, roots: readonly string[]) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'RootError';
    this.roots = roots;
  }
}

/**
 * The folders the tools may run in: each `--root` resolved against `cwd`
 * with symlinks followed (on Windows in the long native form), without
 * duplicates; `cwd` when none is given.
 */
export function normalizeRoots(roots: readonly string[], cwd: string): string[] {
  const given = roots.length > 0 ? roots : [cwd];
  const normalized: string[] = [];
  for (const root of given) {
    const real = realDirectory(path.resolve(cwd, root));
    if (real === undefined) {
      throw new RootError(`root ${root} is not a directory`, normalized);
    }
    if (!normalized.includes(real)) {
      normalized.push(real);
    }
  }
  return normalized;
}

/**
 * The directory to run the CLI in for a tool's `repository` argument. It
 * must resolve, symlinks followed, to a root or a folder inside one. Without
 * `repository` there must be exactly one root. A relative path is resolved
 * against the only root; with several roots it must be absolute.
 */
export function resolveRepository(roots: readonly string[], repository: string | undefined): string {
  const listed = roots.join(', ');
  if (repository === undefined || repository === '') {
    if (roots.length === 1 && roots[0] !== undefined) {
      return roots[0];
    }
    throw new RootError(`the server has several roots: ${listed}; pass repository with one of them`, roots);
  }
  if (!path.isAbsolute(repository) && roots.length !== 1) {
    throw new RootError(`repository must be an absolute path inside one of the roots: ${listed}`, roots);
  }
  const requested = path.resolve(roots[0] ?? '', repository);
  const real = realDirectory(requested);
  if (real === undefined) {
    throw new RootError(`repository ${repository} does not exist or is not a directory`, roots);
  }
  if (!roots.some((root) => isInside(real, root))) {
    throw new RootError(`repository ${repository} is outside the allowed roots: ${listed}`, roots);
  }
  return real;
}

function isInside(target: string, root: string): boolean {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

// The client's canonical form, which its results use: on Windows the long
// native path (8.3 short names expanded), so roots, repositories and the
// repoRoot the CLI reports compare equal.
function realDirectory(target: string): string | undefined {
  try {
    const real = realNativePath(target);
    return statSync(real).isDirectory() ? real : undefined;
  } catch {
    return undefined;
  }
}
