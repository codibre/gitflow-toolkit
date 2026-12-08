import type { Host } from '../src/host.js';

/** A host whose file system is the given set of file paths. */
export function fakeHost(platform: NodeJS.Platform, env: Record<string, string>, files: string[]): Host {
  const existing = new Set(files);
  return { platform, env, isFile: (path) => existing.has(path) };
}
