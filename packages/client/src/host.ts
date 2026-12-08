import { statSync } from 'node:fs';
import path from 'node:path';

/** What the location functions read from the machine; injected in tests. */
export interface Host {
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  /** True when the path exists and is a file (symbolic links followed). */
  isFile(path: string): boolean;
}

export const nodeHost: Host = {
  platform: process.platform,
  env: process.env,
  isFile(file) {
    try {
      return statSync(file).isFile();
    } catch {
      return false;
    }
  },
};

export function pathApi(host: Host): path.PlatformPath {
  return host.platform === 'win32' ? path.win32 : path.posix;
}

/** Reads an environment variable; names are case-insensitive on Windows. */
export function getEnv(host: Host, name: string): string | undefined {
  if (host.platform !== 'win32') {
    return host.env[name];
  }
  const wanted = name.toLowerCase();
  const key = Object.keys(host.env).find((candidate) => candidate.toLowerCase() === wanted);
  return key === undefined ? undefined : host.env[key];
}

/** The absolute directories of PATH, in order. */
export function pathDirectories(host: Host): string[] {
  const api = pathApi(host);
  const value = getEnv(host, 'PATH') ?? '';
  return value.split(api.delimiter).filter((dir) => dir !== '' && api.isAbsolute(dir));
}
