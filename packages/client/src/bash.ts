import { BashNotFoundError } from './errors.js';
import { getEnv, type Host, nodeHost, pathApi, pathDirectories } from './host.js';

export interface LocateBashOptions {
  /** Explicit bash executable (on Windows, Git for Windows' `bin\bash.exe`). */
  bashPath?: string | undefined;
}

/**
 * Finds the bash that runs the CLI. POSIX: `bashPath`, then `bash` on PATH.
 * Windows: `bashPath`, then the Git for Windows bash next to a `git.exe` on
 * PATH, then the standard install locations; the WSL launcher is never used.
 */
export function locateBash(options: LocateBashOptions, host: Host = nodeHost): string {
  const candidates = host.platform === 'win32' ? windowsCandidates(options, host) : posixCandidates(options, host);
  const tried: string[] = [];
  for (const candidate of candidates) {
    if (host.platform === 'win32' && isWslLauncher(candidate, host)) {
      continue;
    }
    if (!tried.includes(candidate)) {
      tried.push(candidate);
    }
    if (host.isFile(candidate)) {
      return candidate;
    }
  }
  throw new BashNotFoundError(tried);
}

/** Git for Windows bash reads `C:/dir/file` reliably; POSIX paths are kept. */
export function toBashScriptPath(file: string, platform: NodeJS.Platform): string {
  return platform === 'win32' ? file.replace(/\\/g, '/') : file;
}

function posixCandidates(options: LocateBashOptions, host: Host): string[] {
  const api = pathApi(host);
  return [...optional(options.bashPath), ...pathDirectories(host).map((dir) => api.join(dir, 'bash'))];
}

function windowsCandidates(options: LocateBashOptions, host: Host): string[] {
  const api = pathApi(host);
  const fromGit = pathDirectories(host)
    .filter((dir) => host.isFile(api.join(dir, 'git.exe')))
    .map((dir) => api.join(gitInstallRoot(dir, host), 'bin', 'bash.exe'));
  const installRoots = [
    getEnv(host, 'ProgramFiles'),
    getEnv(host, 'ProgramW6432'),
    getEnv(host, 'ProgramFiles(x86)'),
  ].filter((root): root is string => root !== undefined && root !== '');
  const localAppData = getEnv(host, 'LOCALAPPDATA');

  return [
    ...optional(options.bashPath),
    ...fromGit,
    ...installRoots.map((root) => api.join(root, 'Git', 'bin', 'bash.exe')),
    ...(localAppData ? [api.join(localAppData, 'Programs', 'Git', 'bin', 'bash.exe')] : []),
  ];
}

// git.exe lives in <root>\cmd, <root>\bin or <root>\mingw64\bin (or mingw32,
// clangarm64...); bash.exe always lives in <root>\bin.
function gitInstallRoot(gitDir: string, host: Host): string {
  const api = pathApi(host);
  const parent = api.dirname(gitDir);
  const name = api.basename(gitDir).toLowerCase();
  if (name === 'bin' && /^(mingw|clang|ucrt)/i.test(api.basename(parent))) {
    return api.dirname(parent);
  }
  return parent;
}

// C:\Windows\System32\bash.exe and the WindowsApps alias start WSL, which
// cannot read Windows paths as the CLI expects.
function isWslLauncher(candidate: string, host: Host): boolean {
  const api = pathApi(host);
  const file = api.normalize(candidate).toLowerCase();
  const roots = [getEnv(host, 'SystemRoot') ?? 'C:\\Windows', getEnv(host, 'windir')];
  const localAppData = getEnv(host, 'LOCALAPPDATA');
  if (localAppData) {
    roots.push(api.join(localAppData, 'Microsoft', 'WindowsApps'));
  }
  return roots.some((root) => root !== undefined && root !== '' && file.startsWith(`${api.normalize(root).toLowerCase()}\\`));
}

function optional(value: string | undefined): string[] {
  return value === undefined || value === '' ? [] : [value];
}
